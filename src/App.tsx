/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { GoogleGenAI, GenerateContentResponse } from "@google/genai";
import { 
  Upload, 
  Image as ImageIcon, 
  RefreshCw, 
  Save, 
  Trash2, 
  ChevronRight, 
  BookOpen,
  Loader2,
  CheckCircle2,
  X
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import { cn } from './lib/utils';

// Types
interface Problem {
  id: string;
  originalImage?: string;
  recognizedText: string;
  similarProblems: string[];
  timestamp: number;
}

const MODEL_NAME = "gemini-3-flash-preview";

export default function App() {
  const [image, setImage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [recognizedProblem, setRecognizedProblem] = useState<string | null>(null);
  const [similarProblems, setSimilarProblems] = useState<string[]>([]);
  const [savedProblems, setSavedProblems] = useState<Problem[]>([]);
  const [activeTab, setActiveTab] = useState<'upload' | 'history'>('upload');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Initialize AI
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

  // Load saved problems
  useEffect(() => {
    const saved = localStorage.getItem('smart_wrong_problems');
    if (saved) {
      try {
        setSavedProblems(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to parse saved problems", e);
      }
    }
  }, []);

  // Save to localStorage
  const saveToLocal = (newProblems: Problem[]) => {
    localStorage.setItem('smart_wrong_problems', JSON.stringify(newProblems));
    setSavedProblems(newProblems);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setImage(reader.result as string);
        processImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const processImage = async (base64Data: string) => {
    setIsProcessing(true);
    setRecognizedProblem(null);
    setSimilarProblems([]);

    try {
      const base64Content = base64Data.split(',')[1];
      
      // Step 1: Recognize the problem
      const ocrResponse = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: [
          {
            parts: [
              { inlineData: { data: base64Content, mimeType: "image/jpeg" } },
              { text: "请识别这张图片中的题目内容。如果有多道题，请识别最清晰的那一道。请只返回题目文本，不要包含其他解释。" }
            ]
          }
        ]
      });

      const recognizedText = ocrResponse.text || "未能识别题目内容";
      setRecognizedProblem(recognizedText);

      // Step 2: Generate 3 similar problems
      await generateSimilar(recognizedText);
    } catch (error) {
      console.error("Error processing image:", error);
      setRecognizedProblem("识别出错，请重试。");
    } finally {
      setIsProcessing(false);
    }
  };

  const generateSimilar = async (text: string) => {
    setIsProcessing(true);
    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `基于以下题目，生成3道考察相同知识点、难度相近但内容不同的相似题型。请以Markdown格式输出，每道题之间用'---'分隔。\n\n原题内容：\n${text}`,
      });

      const result = response.text || "";
      const splitProblems = result.split('---').map(p => p.trim()).filter(p => p.length > 0);
      setSimilarProblems(splitProblems.slice(0, 3));
    } catch (error) {
      console.error("Error generating similar problems:", error);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSave = () => {
    if (!recognizedProblem) return;

    const newProblem: Problem = {
      id: Date.now().toString(),
      originalImage: image || undefined,
      recognizedText: recognizedProblem,
      similarProblems: similarProblems,
      timestamp: Date.now(),
    };

    const updated = [newProblem, ...savedProblems];
    saveToLocal(updated);
    alert("错题已保存到本地！");
  };

  const handleDelete = (id: string) => {
    const updated = savedProblems.filter(p => p.id !== id);
    saveToLocal(updated);
  };

  const reset = () => {
    setImage(null);
    setRecognizedProblem(null);
    setSimilarProblems([]);
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#1A1A1A] font-sans">
      {/* Header */}
      <header className="bg-white border-b border-[#E5E7EB] sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
              <BookOpen className="text-white w-5 h-5" />
            </div>
            <h1 className="text-xl font-bold tracking-tight">智能错题本</h1>
          </div>
          <nav className="flex gap-1 bg-[#F3F4F6] p-1 rounded-lg">
            <button 
              onClick={() => setActiveTab('upload')}
              className={cn(
                "px-4 py-1.5 rounded-md text-sm font-medium transition-all",
                activeTab === 'upload' ? "bg-white shadow-sm text-blue-600" : "text-gray-500 hover:text-gray-700"
              )}
            >
              上传识别
            </button>
            <button 
              onClick={() => setActiveTab('history')}
              className={cn(
                "px-4 py-1.5 rounded-md text-sm font-medium transition-all",
                activeTab === 'history' ? "bg-white shadow-sm text-blue-600" : "text-gray-500 hover:text-gray-700"
              )}
            >
              我的错题 ({savedProblems.length})
            </button>
          </nav>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8">
        <AnimatePresence mode="wait">
          {activeTab === 'upload' ? (
            <motion.div 
              key="upload-tab"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              {/* Upload Area */}
              {!image ? (
                <div 
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-gray-300 rounded-2xl p-12 flex flex-col items-center justify-center bg-white hover:border-blue-400 hover:bg-blue-50/30 transition-all cursor-pointer group"
                >
                  <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                    <Upload className="text-blue-600 w-8 h-8" />
                  </div>
                  <h2 className="text-lg font-semibold mb-1">点击或拖拽上传错题图片</h2>
                  <p className="text-gray-500 text-sm">支持 JPG, PNG 格式</p>
                  <input 
                    type="file" 
                    ref={fileInputRef} 
                    onChange={handleImageUpload} 
                    accept="image/*" 
                    className="hidden" 
                  />
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Preview & Recognition */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm relative">
                      <button 
                        onClick={reset}
                        className="absolute top-2 right-2 p-1.5 bg-white/80 backdrop-blur rounded-full border border-gray-200 hover:bg-gray-100 transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                      <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5" /> 原图预览
                      </h3>
                      <img src={image} alt="Original" className="w-full rounded-lg object-contain max-h-[300px]" />
                    </div>

                    <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm flex flex-col">
                      <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" /> 识别结果
                      </h3>
                      {isProcessing && !recognizedProblem ? (
                        <div className="flex-1 flex flex-col items-center justify-center py-12">
                          <Loader2 className="w-8 h-8 text-blue-600 animate-spin mb-3" />
                          <p className="text-sm text-gray-500">正在识别题目...</p>
                        </div>
                      ) : (
                        <div className="prose prose-sm max-w-none text-gray-800 flex-1 overflow-auto">
                          <ReactMarkdown>{recognizedProblem || ""}</ReactMarkdown>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Generated Problems */}
                  {(similarProblems.length > 0 || isProcessing) && (
                    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                      <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
                        <h3 className="font-bold flex items-center gap-2">
                          <RefreshCw className={cn("w-4 h-4 text-blue-600", isProcessing && "animate-spin")} />
                          AI 相似题推荐
                        </h3>
                        <div className="flex gap-2">
                          <button 
                            onClick={() => recognizedProblem && generateSimilar(recognizedProblem)}
                            disabled={isProcessing}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-50 transition-colors"
                          >
                            <RefreshCw className="w-3 h-3" /> 换一批
                          </button>
                          <button 
                            onClick={handleSave}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors"
                          >
                            <Save className="w-3 h-3" /> 保存错题
                          </button>
                        </div>
                      </div>
                      
                      <div className="p-6 space-y-8">
                        {isProcessing && similarProblems.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-12">
                            <Loader2 className="w-8 h-8 text-blue-600 animate-spin mb-3" />
                            <p className="text-sm text-gray-500">正在生成相似题型...</p>
                          </div>
                        ) : (
                          similarProblems.map((prob, idx) => (
                            <div key={idx} className="relative pl-8 group">
                              <div className="absolute left-0 top-0 w-6 h-6 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center text-xs font-bold border border-blue-100">
                                {idx + 1}
                              </div>
                              <div className="prose prose-sm max-w-none text-gray-700">
                                <ReactMarkdown>{prob}</ReactMarkdown>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          ) : (
            <motion.div 
              key="history-tab"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-4"
            >
              {savedProblems.length === 0 ? (
                <div className="text-center py-20 bg-white rounded-2xl border border-gray-200">
                  <div className="w-16 h-16 bg-gray-50 rounded-full flex items-center justify-center mx-auto mb-4">
                    <BookOpen className="text-gray-300 w-8 h-8" />
                  </div>
                  <h3 className="text-lg font-medium text-gray-900">暂无保存的错题</h3>
                  <p className="text-gray-500 mt-1">快去上传识别第一道错题吧</p>
                  <button 
                    onClick={() => setActiveTab('upload')}
                    className="mt-6 px-6 py-2 bg-blue-600 text-white rounded-xl font-medium hover:bg-blue-700 transition-colors"
                  >
                    去上传
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4">
                  {savedProblems.map((item) => (
                    <div key={item.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden group hover:border-blue-200 transition-colors">
                      <div className="p-6">
                        <div className="flex justify-between items-start mb-4">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-gray-400">
                              {new Date(item.timestamp).toLocaleDateString()}
                            </span>
                            <span className="w-1 h-1 bg-gray-300 rounded-full" />
                            <span className="text-xs font-medium text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
                              {item.similarProblems.length} 道相似题
                            </span>
                          </div>
                          <button 
                            onClick={() => handleDelete(item.id)}
                            className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all opacity-0 group-hover:opacity-100"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        
                        <div className="line-clamp-3 prose prose-sm max-w-none text-gray-800 mb-4">
                          <ReactMarkdown>{item.recognizedText}</ReactMarkdown>
                        </div>

                        <div className="flex items-center justify-between pt-4 border-t border-gray-50">
                          <div className="flex -space-x-2">
                            {[1, 2, 3].map(i => (
                              <div key={i} className="w-6 h-6 rounded-full bg-gray-100 border-2 border-white flex items-center justify-center text-[10px] font-bold text-gray-400">
                                {i}
                              </div>
                            ))}
                          </div>
                          <button 
                            onClick={() => {
                              setImage(item.originalImage || null);
                              setRecognizedProblem(item.recognizedText);
                              setSimilarProblems(item.similarProblems);
                              setActiveTab('upload');
                            }}
                            className="text-sm font-medium text-blue-600 flex items-center gap-1 hover:gap-2 transition-all"
                          >
                            查看详情 <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Footer */}
      <footer className="py-12 text-center text-gray-400 text-sm">
        <p>© 2026 智能错题本 · AI 驱动的学习助手</p>
      </footer>
    </div>
  );
}
