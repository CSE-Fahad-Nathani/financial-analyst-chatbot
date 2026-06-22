import { askGroq, analyzeFinancialReport } from "./services/groqService";
import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  BarChart, Bar, PieChart, Pie, Cell, Legend,
  CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer,
} from "recharts";
import './App.css';
import { extractPdfText } from "./utils/pdfExtractor";

const CHART_COLORS = {
  positive: "#10b981",
  negative: "#ef4444",
  accent: "#6366f1",
  muted: "#64748b",
};
const PIE_COLORS = ["#10b981", "#ef4444", "#6366f1"];

function parseFinancialNumber(value) {
  if (!value || value === "N/A") return 0;
  return Number(
    String(value)
      .replace(/\$/g, "").replace(/,/g, "").replace(/million/gi, "")
      .replace(/\(/g, "-").replace(/\)/g, "").trim()
  ) || 0;
}
function formatTooltipValue(value) { return `$${value.toLocaleString()}M`; }

// ── Draggable Chat ────────────────────────────────────────────────────────────
function DraggableChat({ show, onClose, messages, isLoading, question, setQuestion, handleAsk, handleKeyDown, pdfText, messagesEndRef }) {
  const [pos, setPos] = useState({ x: window.innerWidth - 460, y: window.innerHeight - 580 });
  const dragging = useRef(false);
  const offset = useRef({ x: 0, y: 0 });
  

  const onMouseMove = useCallback((e) => {
    if (!dragging.current) return;
    setPos({
      x: Math.max(0, Math.min(window.innerWidth - 440, e.clientX - offset.current.x)),
      y: Math.max(0, Math.min(window.innerHeight - 540, e.clientY - offset.current.y)),
    });
  }, []);

  const onMouseUp = useCallback(() => {
    dragging.current = false;
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
  }, [onMouseMove]);

  const onMouseDown = (e) => {
    dragging.current = true;
    offset.current = { x: e.clientX - pos.x, y: e.clientY - pos.y };
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };

  if (!show) return null;

  return (
    <div className="chat-panel" style={{ left: pos.x, top: pos.y }}>
      <div className="chat-panel-header" onMouseDown={onMouseDown}>
        <div className="chat-panel-title">
          <span className="chat-panel-dot" />
          AI Assistant
          <span className="chat-drag-hint">· drag to move</span>
        </div>
        <button className="chat-panel-close" onClick={onClose}>✕</button>
      </div>

      <div className="chat-messages">
        {messages.length === 0 && (
          <div className="chat-hint">
            <div className="chat-hint-icon">✦</div>
            <p>Ask anything about the uploaded report — metrics, trends, comparisons.</p>
          </div>
        )}
        {messages.map((msg, i) => (
          <div key={i} className={`chat-bubble-row ${msg.role === 'user' ? 'chat-row-user' : 'chat-row-ai'}`}>
            <div className={msg.role === 'user' ? 'chat-bubble-user' : 'chat-bubble-ai'}>
              {msg.content}
            </div>
          </div>
        ))}
        {isLoading && (
          <div className="chat-bubble-row chat-row-ai">
            <div className="chat-bubble-ai chat-typing"><span /><span /><span /></div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="chat-panel-input">
        <input
          type="text"
          placeholder={pdfText ? "Ask anything about this report…" : "Upload a PDF first"}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={!pdfText || isLoading}
        />
        <button onClick={handleAsk} disabled={!question.trim() || isLoading || !pdfText}>↑</button>
      </div>
    </div>
  );
}

// ── Main App ──────────────────────────────────────────────────────────────────
export default function App() {
  const [pdfUrl, setPdfUrl] = useState(null);
  const [pdfText, setPdfText] = useState("");
  const [fileName, setFileName] = useState("");
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");
  

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, isLoading]);
  useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); }, [pdfUrl]);

  const handleFileChange = useCallback(async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    if (file.type !== "application/pdf") { setError("Please select a valid PDF file."); return; }
    setError(null); setFileName(file.name);
    setPdfUrl(URL.createObjectURL(file));
    setIsParsing(true); setMessages([]); setAnalysis(null); setActiveTab("overview");
    try {
      const extractedText = await extractPdfText(file);
      setPdfText(extractedText);
      setIsAnalyzing(true);
      const reportAnalysis = await analyzeFinancialReport(extractedText);
      setAnalysis(reportAnalysis);
    } catch (err) {
      setError(err?.message || "Failed to process the PDF.");
    } finally { setIsParsing(false); setIsAnalyzing(false); }
  }, []);

  const handleAsk = useCallback(async () => {
    const trimmed = question.trim();
    if (!trimmed || isLoading) return;
    setMessages((prev) => [...prev, { role: "user", content: trimmed }]);
    setQuestion(""); setIsLoading(true);
    try {
      const answer = await askGroq(trimmed, pdfText, messages);
      setMessages((prev) => [...prev, { role: "assistant", content: answer }]);
    } catch {
      setMessages((prev) => [...prev, { role: "assistant", content: "Something went wrong. Please try again." }]);
    } finally { setIsLoading(false); }
  }, [question, isLoading, pdfText, messages]);

  const handleKeyDown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleAsk(); } };

  const incomeStatementData = useMemo(() => {
    if (!analysis?.metrics) return [];
    return [
      { name: "Revenue", value: parseFinancialNumber(analysis.metrics.revenue) },
      { name: "Gross Profit", value: parseFinancialNumber(analysis.metrics.grossProfit) },
      { name: "Op. Income", value: parseFinancialNumber(analysis.metrics.operatingIncome) },
      { name: "Net Income", value: parseFinancialNumber(analysis.metrics.netIncome) },
    ];
  }, [analysis]);

  const financialPositionData = useMemo(() => {
    if (!analysis?.metrics) return [];
    return [
      { name: "Cash", value: parseFinancialNumber(analysis.metrics.cash) },
      { name: "Debt", value: parseFinancialNumber(analysis.metrics.debt) },
      { name: "Equity", value: parseFinancialNumber(analysis.metrics.equity) },
    ];
  }, [analysis]);

  const capitalStructureData = useMemo(() => {
    if (!analysis?.metrics) return [];
    return [
      { name: "Cash", value: Math.abs(parseFinancialNumber(analysis.metrics.cash)) },
      { name: "Debt", value: Math.abs(parseFinancialNumber(analysis.metrics.debt)) },
      { name: "Equity", value: Math.abs(parseFinancialNumber(analysis.metrics.equity)) },
    ];
  }, [analysis]);

  const healthScoreColor = useMemo(() => {
    if (!analysis?.healthScore) return CHART_COLORS.muted;
    const score = Number(analysis.healthScore);
    if (score >= 70) return CHART_COLORS.positive;
    if (score >= 40) return "#f59e0b";
    return CHART_COLORS.negative;
  }, [analysis]);

  const kpis = analysis?.metrics ? [
    { label: "Revenue", value: analysis.metrics.revenue },
    { label: "Net Income", value: analysis.metrics.netIncome },
    { label: "Gross Profit", value: analysis.metrics.grossProfit },
    { label: "Cash", value: analysis.metrics.cash },
    { label: "Total Debt", value: analysis.metrics.debt },
    { label: "Equity", value: analysis.metrics.equity },
  ] : [];

  const tooltipStyle = {
    contentStyle: { background: "#1e2433", border: "1px solid #2d3550", borderRadius: "6px", fontSize: "12px" },
    labelStyle: { color: "#cbd5e1" },
    cursor: { fill: "rgba(99,102,241,0.07)" },
  };

  return (
    <div className="shell">

      {/* ── TOPBAR ── */}
      <header className="topbar">
        <div className="topbar-brand">
          <div className="brand-icon">FA</div>
          <div>
            <div className="brand-name">Financial Analyst</div>
            <div className="brand-sub">AI-Powered Report Intelligence</div>
          </div>
        </div>

        <div className="topbar-center">
          {fileName && (
            <div className="topbar-file">
              <span className="topbar-file-dot" />
              <span className="topbar-file-name">{fileName}</span>
            </div>
          )}
        </div>

        <div className="topbar-actions">
          <button className="btn-ghost" onClick={() => window.open("https://www.apple.com/newsroom/pdfs/fy2026q2/FY26_Q2_Consolidated_Financial_Statements.pdf", "_blank")}>
            Sample Report ↗
          </button>
          <button className="btn-primary" onClick={() => fileInputRef.current?.click()}>
            {fileName ? "Replace PDF" : "Upload PDF"}
          </button>
        </div>

        <input ref={fileInputRef} type="file" accept=".pdf" onChange={handleFileChange} hidden />
      </header>

      {/* ── BODY ── */}
      <div className="body">

        {/* LEFT — Dashboard */}
        <div className="dashboard">

          {analysis && (
            <div className="tab-nav">
              {[{ id: "overview", label: "Overview" }, { id: "charts", label: "Charts" }, { id: "summary", label: "Summary" }].map(t => (
                <button key={t.id} className={`tab-btn ${activeTab === t.id ? 'tab-btn-active' : ''}`} onClick={() => setActiveTab(t.id)}>
                  {t.label}
                </button>
              ))}
            </div>
          )}

          {error && <div className="error-bar">⚠ {error}</div>}

          {/* Empty */}
          {!analysis && !isAnalyzing && !isParsing && (
            <div className="fill-center">
              <div className="empty-glyph">◈</div>
              <h3>No Report Loaded</h3>
              <p>Upload a financial report (10-K, 10-Q, annual report) to begin analysis.</p>
              <button className="btn-primary" style={{ marginTop: 8 }} onClick={() => fileInputRef.current?.click()}>
                Upload PDF
              </button>
            </div>
          )}

          {/* Loading */}
          {(isAnalyzing || isParsing) && (
            <div className="fill-center">
              <div className="spinner" />
              <h3>{isParsing ? "Extracting PDF" : "Analyzing Report"}</h3>
              <p>{isParsing ? "Reading document text…" : "Parsing metrics and generating insights…"}</p>
            </div>
          )}

          {/* ── OVERVIEW TAB ── */}
          {analysis && activeTab === "overview" && (
            <div className="tab-overview">
              <div className="overview-header">
                <div className="overview-company">
                  <span className="eyebrow">Company</span>
                  <h2>{analysis.company}</h2>
                </div>
                <div className="health-chip" style={{ '--hc': healthScoreColor }}>
                  <div className="health-score">{analysis.healthScore}</div>
                  <div className="health-label">{analysis.healthLabel}</div>
                </div>
              </div>

              <div className="kpi-grid">
                {kpis.map((k) => (
                  <div key={k.label} className="kpi-card">
                    <span className="kpi-label">{k.label}</span>
                    <strong className="kpi-value">{k.value}</strong>
                  </div>
                ))}
              </div>

              <div className="overview-charts">
                <div className="chart-card">
                  <div className="chart-header">
                    <h4>Income Statement</h4>
                    <span className="chart-unit">USD Millions</span>
                  </div>
                  <div className="chart-fill">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={incomeStatementData} margin={{ top: 4, right: 8, left: -8, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                        <XAxis dataKey="name" stroke="#64748b" tick={{ fontSize: 10, fill: "#64748b" }} tickLine={false} axisLine={{ stroke: "#2d3550" }} />
                        <YAxis stroke="#64748b" tick={{ fontSize: 10, fill: "#64748b" }} tickLine={false} axisLine={false} tickFormatter={(v) => `$${v}M`} />
                        <Tooltip formatter={formatTooltipValue} {...tooltipStyle} />
                        <Bar dataKey="value" radius={[3, 3, 0, 0]}>
                          {incomeStatementData.map((entry, index) => (
                            <Cell key={index} fill={entry.value < 0 ? CHART_COLORS.negative : CHART_COLORS.accent} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="chart-card">
                  <div className="chart-header">
                    <h4>Capital Structure</h4>
                    <span className="chart-unit">Cash / Debt / Equity</span>
                  </div>
                  <div className="chart-fill">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={capitalStructureData} cx="50%" cy="50%" innerRadius="35%" outerRadius="60%" paddingAngle={3} dataKey="value" nameKey="name">
                          {capitalStructureData.map((_, index) => (
                            <Cell key={index} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={formatTooltipValue} {...tooltipStyle} />
                        <Legend wrapperStyle={{ fontSize: "11px", color: "#94a3b8" }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── CHARTS TAB ── */}
          {analysis && activeTab === "charts" && (
            <div className="tab-charts">
              <div className="chart-card">
                <div className="chart-header">
                  <h4>Income Statement Breakdown</h4>
                  <span className="chart-unit">USD Millions</span>
                </div>
                <div className="chart-fill">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={incomeStatementData} margin={{ top: 8, right: 16, left: -4, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                      <XAxis dataKey="name" stroke="#64748b" tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={{ stroke: "#2d3550" }} />
                      <YAxis stroke="#64748b" tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} tickFormatter={(v) => `$${v}M`} />
                      <Tooltip formatter={formatTooltipValue} {...tooltipStyle} />
                      <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                        {incomeStatementData.map((entry, index) => (
                          <Cell key={index} fill={entry.value < 0 ? CHART_COLORS.negative : CHART_COLORS.accent} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="chart-card">
                <div className="chart-header">
                  <h4>Financial Position</h4>
                  <span className="chart-unit">USD Millions</span>
                </div>
                <div className="chart-fill">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart layout="vertical" data={financialPositionData} margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" horizontal={false} />
                      <XAxis type="number" stroke="#64748b" tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={{ stroke: "#2d3550" }} tickFormatter={(v) => `$${v}M`} />
                      <YAxis type="category" dataKey="name" stroke="#64748b" tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} width={55} />
                      <Tooltip formatter={formatTooltipValue} {...tooltipStyle} />
                      <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                        {financialPositionData.map((entry, index) => (
                          <Cell key={index} fill={entry.name === "Debt" ? CHART_COLORS.negative : CHART_COLORS.positive} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {/* ── SUMMARY TAB ── */}
          {analysis && activeTab === "summary" && (
            <div className="tab-summary">
              <div className="summary-meta">
                <span className="eyebrow">Executive Summary</span>
                <h2>{analysis.company}</h2>
                <div className="summary-score-row">
                  <span className="summary-score" style={{ color: healthScoreColor }}>{analysis.healthScore}</span>
                  <span className="summary-label">{analysis.healthLabel}</span>
                </div>
              </div>
              <ul className="summary-list">
                {analysis.summary?.map((item, i) => (
                  <li key={i}>
                    <span className="summary-idx">{String(i + 1).padStart(2, '0')}</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

        </div>

        {/* RIGHT — PDF Viewer */}
        <div className="pdf-pane">
          {!pdfUrl ? (
            <label className="upload-zone">
              <input type="file" accept=".pdf" onChange={handleFileChange} hidden />
              <div className="upload-plus">+</div>
              <p className="upload-label">Click to upload a PDF</p>
              <p className="upload-sub">10-K · 10-Q · Annual Reports</p>
            </label>
          ) : (
            <div className="pdf-viewer">
              <div className="pdf-bar">
                <span className="pdf-bar-name">{fileName}</span>
                {isParsing && (
                  <span className="pdf-bar-status">
                    <span className="pdf-bar-spinner" /> Extracting…
                  </span>
                )}
                <label className="pdf-bar-replace">
                  Replace
                  <input type="file" accept=".pdf" onChange={handleFileChange} hidden />
                </label>
              </div>
              <iframe src={pdfUrl} title="PDF Viewer" className="pdf-frame" />
            </div>
          )}
        </div>
      </div>

      {/* ── AI CHAT FAB ── */}
      <button
        className={`chat-fab ${showChat ? 'chat-fab-open' : ''}`}
        onClick={() => setShowChat(!showChat)}
        aria-label="Toggle AI Assistant"
      >
        {showChat ? (
          <span className="chat-fab-close">✕</span>
        ) : (
          <>
            <span className="chat-fab-icon">✦</span>
            <span className="chat-fab-label">Ask AI</span>
            <span className="chat-fab-pulse" />
          </>
        )}
      </button>

      {/* ── DRAGGABLE CHAT ── */}
      <DraggableChat
        show={showChat}
        onClose={() => setShowChat(false)}
        messages={messages}
        isLoading={isLoading}
        question={question}
        setQuestion={setQuestion}
        handleAsk={handleAsk}
        handleKeyDown={handleKeyDown}
        pdfText={pdfText}
        messagesEndRef={messagesEndRef}
      />
    </div>
  );
}