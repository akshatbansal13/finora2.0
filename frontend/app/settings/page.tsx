"use client";

import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Globe, Info, Sparkles, ExternalLink } from "lucide-react";
import PageTransition from "@/components/PageTransition";
import SpatialCard from "@/components/SpatialCard";
import { fadeUp } from "@/lib/animations";
import { api, API_BASE, type Health } from "@/lib/api";

const tabs = [
  { key: "api", label: "API", icon: Globe },
  { key: "about", label: "About", icon: Info },
];

const techStack = [
  "Next.js 16", "React 19", "TypeScript", "Tailwind CSS v4", "Framer Motion",
  "FastAPI", "SQLAlchemy", "PostgreSQL", "Redis", "Qdrant",
  "LangGraph", "OpenRouter", "HuggingFace", "PyPortfolioOpt",
];

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState("api");
  const [health, setHealth] = useState<{ loaded: boolean; data: Health | null }>({ loaded: false, data: null });

  useEffect(() => {
    api.health().then((res) => setHealth({ loaded: true, data: res.success ? res.data : null }));
  }, []);

  const services: [string, boolean, string][] = health.data ? [
    ["Database", health.data.database, health.data.database ? health.data.database_kind : "Not reachable"],
    ["AI model", health.data.ai_key, health.data.ai_key ? health.data.ai_model : "Add OPENROUTER_API_KEY to .env"],
    ["SEC filing import", health.data.sec_import, health.data.sec_import ? "Ready" : "Add SEC_USER_AGENT to .env"],
  ] : [];

  return (
    <PageTransition className="space-y-6">
      {/* Header */}
      <motion.div variants={fadeUp} initial="hidden" animate="visible">
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="text-muted-foreground mt-1 text-sm">Connection status and app details</p>
      </motion.div>

      {/* Tabs */}
      <motion.div variants={fadeUp} initial="hidden" animate="visible" transition={{ delay: 0.1 }}>
        <div className="flex gap-1 p-1 rounded-xl glass w-fit">
          {tabs.map((tab) => (
            <button key={tab.key} onClick={() => setActiveTab(tab.key)} className="relative px-4 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer">
              {activeTab === tab.key && (
                <motion.div layoutId="settings-tab" className="absolute inset-0 bg-white/[0.08] rounded-lg" transition={{ type: "spring", stiffness: 300, damping: 30 }} />
              )}
              <span className={`relative z-10 flex items-center gap-1.5 ${activeTab === tab.key ? "text-white" : "text-muted-foreground"}`}>
                <tab.icon className="w-3.5 h-3.5" />
                {tab.label}
              </span>
            </button>
          ))}
        </div>
      </motion.div>

      {/* API */}
      {activeTab === "api" && (
        <motion.div key="api" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
          <SpatialCard hoverGlow="cyan">
            <h3 className="text-sm font-semibold text-white mb-4">Backend Configuration</h3>
            <div className="space-y-4">
              <div>
                <label className="text-xs text-muted-foreground mb-1.5 block">API Endpoint</label>
                <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-white/[0.03] border border-white/[0.04]">
                  <code className="text-sm text-emerald-400 font-mono">{API_BASE}</code>
                  <div className="ml-auto flex items-center gap-1.5">
                    <div className={`w-2 h-2 rounded-full ${health.data ? "bg-emerald-500" : health.loaded ? "bg-red-500" : "bg-white/30"}`} />
                    <span className={`text-xs ${health.data ? "text-emerald-400" : health.loaded ? "text-red-400" : "text-muted-foreground"}`}>{health.data ? "Connected" : health.loaded ? "Not reachable" : "Checking"}</span>
                  </div>
                </div>
              </div>
              {services.map(([name, ok, detail]) => (
                <div key={name} className="flex items-center justify-between gap-4 text-sm">
                  <span className="text-white">{name}</span>
                  <span className={ok ? "text-emerald-400" : "text-amber-400"}>{detail}</span>
                </div>
              ))}
              <div>
                <label className="text-xs text-muted-foreground mb-1.5 block">API Documentation</label>
                <a href={`${API_BASE}/docs`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm text-blue-400 hover:text-blue-300 transition-colors">
                  <ExternalLink className="w-3.5 h-3.5" /> Open Swagger UI
                </a>
              </div>
            </div>
          </SpatialCard>
        </motion.div>
      )}

      {/* About */}
      {activeTab === "about" && (
        <motion.div key="about" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
          <SpatialCard hoverGlow="purple">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-emerald-500 to-blue-500 flex items-center justify-center">
                <Sparkles className="w-6 h-6 text-white" />
              </div>
              <div>
                <p className="text-lg font-bold text-white">Finora</p>
                <p className="text-xs text-muted-foreground">Version 2.0.0</p>
              </div>
            </div>
            <p className="text-sm text-white/60 mb-1 leading-relaxed">
              AI-powered multi-agent investment research platform combining quantitative finance, retrieval-augmented generation, and LangGraph orchestration.
            </p>
            <p className="text-sm text-white/60 mb-8 leading-relaxed">Created by Akshat Bansal :)</p>
            <div>
              <p className="text-xs text-muted-foreground mb-3 font-medium uppercase tracking-wider">Technology Stack</p>
              <div className="flex flex-wrap gap-2">
                {techStack.map((t) => (
                  <span key={t} className="px-2.5 py-1 rounded-lg text-xs font-medium glass text-muted-foreground">{t}</span>
                ))}
              </div>
            </div>
          </SpatialCard>
        </motion.div>
      )}
    </PageTransition>
  );
}
