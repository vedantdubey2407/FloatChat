'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Mic, Send } from 'lucide-react';
import { apiPost, errorMessage } from '@/lib/api';
import { formatCoord } from '@/lib/geo';
import type { CameraState, ChatMessage, ChatResponse, FlyToCommand, Mission } from '@/types/naval';

/* Minimal typing for the (non-standard) Web Speech API */
interface SpeechRecognitionResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  onresult: ((e: SpeechRecognitionResultEvent) => void) | null;
  start: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognition(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const SUGGESTIONS = ['Fly to the Great Barrier Reef', 'Why are coral reefs bleaching?', 'Zoom out', 'Generate report'];

interface ChatConsoleProps {
  onCommand: (cmd: FlyToCommand) => void;
  getCamera: () => CameraState;
  mission: Mission | null;
  plannerMode: boolean;
  onTogglePlanner: () => void;
}

export default function ChatConsole({ onCommand, getCamera, mission, plannerMode, onTogglePlanner }: ChatConsoleProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  // Start collapsed on phones so the globe stays visible (this component only renders client-side)
  const [collapsed, setCollapsed] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [history, loading]);

  const generatePDF = async () => {
    const { default: jsPDF } = await import('jspdf'); // loaded only when needed
    const doc = new jsPDF();
    doc.setFillColor(0, 0, 50);
    doc.rect(0, 0, 210, 40, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(22);
    doc.text('FLOATCHAT MISSION REPORT', 20, 25);
    doc.setFontSize(10);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 20, 35);

    doc.setTextColor(0, 0, 0);
    doc.setFontSize(11);
    let y = 52;
    const write = (text: string, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      const lines = doc.splitTextToSize(text, 170) as string[];
      if (y + lines.length * 6 > 280) {
        doc.addPage();
        y = 20;
      }
      doc.text(lines, 20, y);
      y += lines.length * 6 + 4;
    };

    if (mission) {
      write('ACTIVE ROUTE', true);
      write(`From: ${mission.origin.name} (${formatCoord(mission.origin.lat, mission.origin.lng)})`);
      write(`To: ${mission.destination.name} (${formatCoord(mission.destination.lat, mission.destination.lng)})`);
      if (mission.summary) write(mission.summary);
      y += 4;
    }
    write('COMMUNICATIONS LOG', true);
    history.forEach((m) => write(`${m.role === 'user' ? 'YOU' : 'AI'}: ${m.text}`, m.role === 'user'));
    doc.save('floatchat_mission_report.pdf');
  };

  const sendMessage = async (raw: string = input) => {
    const text = raw.trim();
    if (!text || loading) return;

    const priorHistory = history;
    setHistory((h) => [...h, { role: 'user', text }]);
    setInput('');

    if (/\bgenerate (a )?report\b/i.test(text)) {
      await generatePDF();
      setHistory((h) => [...h, { role: 'ai', text: '📄 Mission report downloaded.' }]);
      return;
    }

    setLoading(true);
    try {
      const data = await apiPost<ChatResponse>('/chat', {
        message: text,
        history: priorHistory.slice(-8),
        mission,
        camera: getCamera(),
      });
      setHistory((h) => [...h, { role: 'ai', text: data.reply }]);
      if (data.command) onCommand(data.command);
    } catch (err) {
      setHistory((h) => [...h, { role: 'ai', text: `❌ ${errorMessage(err)}` }]);
    } finally {
      setLoading(false);
    }
  };

  const startListening = () => {
    const Recognition = getSpeechRecognition();
    if (!Recognition) {
      setHistory((h) => [...h, { role: 'ai', text: 'Voice input is not supported in this browser (try Chrome or Edge).' }]);
      return;
    }
    const recognition = new Recognition();
    recognition.lang = 'en-US';
    recognition.continuous = false;
    recognition.onstart = () => setIsListening(true);
    recognition.onend = () => setIsListening(false);
    recognition.onerror = () => setIsListening(false);
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? '';
      if (transcript) sendMessage(transcript);
    };
    recognition.start();
  };

  return (
    <div className="absolute top-20 right-4 z-40 w-[min(22rem,calc(100vw-2rem))] flex flex-col items-end gap-2">
      <button
        type="button"
        onClick={onTogglePlanner}
        aria-pressed={plannerMode}
        className={`px-4 py-2 rounded-full font-bold shadow-lg transition-colors text-sm ${
          plannerMode ? 'bg-yellow-500 text-black' : 'bg-gray-800 text-gray-200 hover:bg-gray-700'
        }`}
      >
        {plannerMode ? '📍 ROUTE MODE: ON (click to exit)' : '⚓ Route Planner'}
      </button>

      <div className="bg-gray-900/90 backdrop-blur-md rounded-xl border border-white/10 w-full shadow-xl">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="w-full flex items-center justify-between px-3 py-2 text-xs font-bold text-gray-300 border-b border-white/10"
          aria-expanded={!collapsed}
        >
          <span>🛰️ FLOATCHAT AI{mission ? ` · route: ${mission.origin.name} → ${mission.destination.name}` : ''}</span>
          {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
        </button>

        {!collapsed && (
          <div className="p-3">
            <div
              ref={scrollRef}
              className="h-56 overflow-y-auto mb-2 p-2 bg-black/20 rounded text-xs flex flex-col gap-2 custom-scrollbar"
              aria-live="polite"
            >
              {history.length === 0 && (
                <div className="text-gray-400 text-center mt-4 space-y-2">
                  <p>Ask about the ocean or tell me where to fly.</p>
                  <div className="flex flex-wrap gap-1 justify-center">
                    {SUGGESTIONS.map((s) => (
                      <button
                        type="button"
                        key={s}
                        onClick={() => sendMessage(s)}
                        className="px-2 py-1 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-[11px]"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {history.map((msg, i) => (
                <div
                  key={i}
                  className={`p-2 rounded max-w-[90%] whitespace-pre-wrap ${
                    msg.role === 'user' ? 'bg-blue-900/50 self-end text-blue-100' : 'bg-gray-800/60 self-start text-gray-200'
                  }`}
                >
                  {msg.text}
                </div>
              ))}
              {loading && <span className="text-yellow-300 text-[10px] animate-pulse">Thinking…</span>}
            </div>

            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
            >
              <button
                type="button"
                onClick={startListening}
                aria-label="Voice input"
                className={`px-2 rounded ${isListening ? 'bg-red-600 animate-pulse' : 'bg-gray-700 hover:bg-gray-600'}`}
              >
                <Mic className="w-4 h-4" />
              </button>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask or command…"
                aria-label="Message"
                maxLength={2000}
                className="w-full bg-black/50 text-white text-xs px-2 py-2 rounded border border-gray-700 focus:border-blue-500 outline-none"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                aria-label="Send"
                className="bg-blue-600 px-3 py-1 rounded hover:bg-blue-500 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
