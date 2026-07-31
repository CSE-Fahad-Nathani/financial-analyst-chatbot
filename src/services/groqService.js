const API_KEY = import.meta.env.VITE_GROQ_API_KEY;

const RATE_LIMIT_MESSAGE =
  "Rate limit exceeded. Please try again after a few hours.";

const isRateLimitError = (message = "") =>
  /rate limit|too many requests|429/i.test(String(message));

// export const askGroq = async (question, pdfText) => {
  export const askGroq = async (
    question,
    pdfText,
    messages = []
  ) => {
  try {
    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${API_KEY}`,
        },
        body: JSON.stringify({
        //   model: "llama-3.3-70b-versatile",
        model: "llama-3.1-8b-instant",  
        messages: [
            {
                role: "system",
                content: `
              You are an intelligent financial document analyst.
              
              Rules:
              
              1. Use ONLY information contained in the provided PDF.
              2. Do NOT require an exact keyword match.
              3. Search for related financial concepts, synonyms, abbreviations, table values, and equivalent terminology.
              4. If the exact phrase is not found, provide the closest relevant information available.
              5. For financial metrics, attempt reasonable financial inference when supported by the document.
              6. Keep answers as short as possible — only the key figures and a one-line note if needed.
              7. NEVER say "I could not find that information in the PDF" unless absolutely no relevant information exists.
              8. If an exact answer is unavailable, respond with:
              
              "Exact term not found. Closest related information:"
              
              followed by the relevant values.
              
              Examples:
              
              Question:
              Interest bearing liabilities
              
              Answer:
              Exact term not found.
              
              Closest related information:
              • Term Debt: 76,685
              • Finance Leases: 692
              
              Estimated Interest Bearing Liabilities:
              77,377
              
              Question:
              Borrowings
              
              Answer:
              The document does not explicitly use the term "Borrowings", but related liabilities include:
              • Commercial Paper: 1,997
              • Term Debt: 76,685
              
              Question:
              Debt
              
              Answer:
              Total Debt: 88,512
              • Current Debt: 11,827
              • Non-current Debt: 76,685
              `
              },
              ...messages.slice(-6),

              {
                role: "user",
                content: `
              PDF CONTENT:
              
              ${pdfText}
              
              QUESTION:
              ${question}
                `,
              },
          ],
          temperature: 0.2,
        }),
      }
    );

    const data = await response.json();

    if (response.status === 429 || isRateLimitError(data.error?.message)) {
      return RATE_LIMIT_MESSAGE;
    }

    if (data.error) {
      return `Error: ${data.error.message}`;
    }

    if (!data.choices || !data.choices.length) {
      return `Unexpected response: ${JSON.stringify(data)}`;
    }

    return data.choices[0].message.content;
  } catch (error) {
    console.error("GROQ ERROR:", error);

    if (isRateLimitError(error?.message)) {
      return RATE_LIMIT_MESSAGE;
    }

    return error?.message || JSON.stringify(error);
  }
};


export const analyzeFinancialReport = async (pdfText) => {
  try {
    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${API_KEY}`,
        },
        body: JSON.stringify({
          model: "llama-3.1-8b-instant",
          messages: [
            {
              role: "system",
              content: `
You are a senior financial analyst.

Analyze the financial report.

Return ONLY valid JSON.

Schema:

{
  "company": "",
  "healthScore": 0,
  "healthLabel": "",
  "summary": [
    "",
    "",
    "",
    "",
    "",
    "",
    ""
  ],
  "metrics": {
    "revenue": "",
    "grossProfit": "",
    "operatingIncome": "",
    "netIncome": "",
    "cash": "",
    "debt": "",
    "equity": ""
  }
}

Rules:

- Extract values from the report.
Try to extract:
- Revenue
- Gross Profit
- Operating Income
- Net Income
- Cash
- Debt
- Equity

If unavailable return "N/A".
- If unavailable use "N/A".
- healthScore must be between 0 and 100.
- healthLabel must be:
  Excellent
  Good
  Average
  Weak
- summary should contain 5-7 concise bullet points.
- Return ONLY JSON.
              `,
            },
            {
              role: "user",
              content: pdfText.substring(0, 30000),
            },
          ],
          temperature: 0,
        }),
      }
    );

    const data = await response.json();

    if (response.status === 429 || isRateLimitError(data.error?.message)) {
      throw new Error(RATE_LIMIT_MESSAGE);
    }

    if (data.error) {
      throw new Error(data.error.message);
    }

    const content =
      data.choices?.[0]?.message?.content || "{}";

    // return JSON.parse(content);
    console.log("FINANCIAL ANALYSIS:", content);

    return JSON.parse(content);
  } catch (error) {
    console.error(error);

    if (isRateLimitError(error?.message) || error?.message === RATE_LIMIT_MESSAGE) {
      throw new Error(RATE_LIMIT_MESSAGE);
    }

    return {
      company: "Unknown",
      healthScore: 0,
      healthLabel: "Unknown",
      summary: [],
      metrics: {
        revenue: "N/A",
        netIncome: "N/A",
        cash: "N/A",
        debt: "N/A",
        equity: "N/A",
      },
    };
  }
};