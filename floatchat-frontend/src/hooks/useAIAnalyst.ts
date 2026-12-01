'use client';

import { useCallback, useRef, useState } from 'react';
import { apiPost, errorMessage } from '@/lib/api';

export interface StormPayload {
  name: string;
  wind: number;
  lat: number;
  lng: number;
  category: string;
  lifecycle: string;
  affected_ships: number;
}

export interface AnalysisResult {
  status: string;
  sitrep: string;
  metadata?: {
    storm_name: string;
    analysis_timestamp: string;
    threat_level: string;
  };
}

/** Requests an AI SITREP for a War Room storm (POST /analyze). */
export function useAIAnalyst() {
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const analyzeStorm = useCallback(async (data: StormPayload) => {
    const id = ++requestId.current;
    setIsAnalyzing(true);
    setError(null);
    setAnalysisResult(null);
    try {
      const result = await apiPost<AnalysisResult>('/analyze', data);
      if (id === requestId.current) setAnalysisResult(result);
    } catch (err) {
      if (id === requestId.current) setError(errorMessage(err));
    } finally {
      if (id === requestId.current) setIsAnalyzing(false);
    }
  }, []);

  const clearAnalysis = useCallback(() => {
    requestId.current++; // ignore any in-flight response
    setAnalysisResult(null);
    setError(null);
    setIsAnalyzing(false);
  }, []);

  return { analyzeStorm, analysisResult, isAnalyzing, error, clearAnalysis };
}
