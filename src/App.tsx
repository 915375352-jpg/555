/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { GoogleGenAI } from "@google/genai";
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
  X,
  Camera,
  AlertCircle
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
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recognizedProblem, setRecognizedProblem] = useState<string | null>(null);
  const [similarProblems, setSimilarProblems] = useState<string[]>([]);
  const [savedProblems, setSavedProblems] = useState<Problem[]>([]);
  const [activeTab, setActiveTab] = useState<'upload' | 'history'>('upload');
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Initialize AI - Create instance inside component to ensure key is fresh
  const getAI = () => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("API Key 未配置，请在设置中添加 GEMINI_API_KEY");
    }
    return new GoogleGenAI({ apiKey });
  };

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

  const saveToLocal = (newProblems: Problem[]) => {
    localStorage.setItem('smart_wrong_problems', JSON.stringify(newProblems));
    setSavedProblems(newProblems);
  };

  // Camera logic
  const startCamera = async () => {
    setIsCameraOpen(true);
    setErrorMsg(null);
    
    // Try multiple constraints to handle different devices (Desktop vs Mobile)
    const constraintsList = [
      { video: { facingMode: { ideal: 'environment' } } }, // Preferred for scanning
      { video: true } // Fallback to any available camera
    ];

    let stream: MediaStream | null = null;
    let lastError: any = null;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg("您的浏览器不支持访问摄像头，请尝试上传图片。");
      setIsCameraOpen(false);
      return;
    }

    for (const constraints of constraintsList) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (stream) break;
      } catch (err) {
        lastError = err;
      }
    }

    if (stream && videoRef.current) {
      videoRef.current.srcObject = stream;
    } else {
      console.error("Camera error:", lastError);
      let friendlyMsg = "无法访问摄像头。";
      if (lastError?.name === 'NotFoundError' || lastError?.name === 'DevicesNotFoundError') {
        friendlyMsg = "未检测到摄像头设备，请尝试上传图片。";
      } else if (lastError?.name === 'NotAllowedError' || lastError?.name === 'PermissionDeniedError') {
        friendlyMsg = "摄像头权限被拒绝，请在浏览器设置中开启权限。";
      }
      setErrorMsg(friendlyMsg);
      setIsCameraOpen(false);
    }
  };

  const stopCamera = () => {
    if (videoRef.current?.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
    }
    setIsCameraOpen(false);
  };

  const capturePhoto = () => {
    if (videoRef.current && canvasRef.current) {
      const context = canvasRef.current.getContext('2d');
      if (context) {
        canvasRef.current.width = videoRef.current.videoWidth;
        canvasRef.current.height = videoRef.current.videoHeight;
        context.drawImage(videoRef.current, 0, 0);
        const dataUrl = canvasRef.current.toDataURL('image/jpeg');
        setImage(dataUrl);
        stopCamera();
        processImage(dataUrl);
      }
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const dataUrl = reader.result as string;
        setImage(dataUrl);
        processImage(dataUrl);
      };
      reader.readAsDataURL(file);
    }
  };

  const processImage = async (base64Data: string) => {
    setIsProcessing(true);
    setErrorMsg(null);
    setRecognizedProblem(null);
    setSimilarProblems([]);
    setStatusMsg("正在分析图片内容...");

    try {
      const ai = getAI();
      const base64Content = base64Data.split(',')[1];
      const mimeType = base64Data.split(';')[0].split(':')[1];
      
      // Step 1: OCR & Recognition
      setStatusMsg("正在识别题目文本...");
      const ocrResponse = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: [
          {
            parts: [
              { inlineData: { data: base64Content, mimeType } },
              { text: "请识别这张图片中的题目。要求：1. 只返回题目文本；2. 如果有选项请保留；3. 忽略手写批改痕迹；4. 如果图片不清晰或没有题目，请返回'未检测到题目'。" }
            ]
          }
        ]
      });

      const recognizedText = ocrResponse.text?.trim() || "";
      
      if (recognizedText.includes("未检测到题目") || recognizedText.length < 5) {
        throw new Error("未能清晰识别题目，请尝试重新拍照或上传更清晰的图片。");
      }

      setRecognizedProblem(recognizedText);

      // Step 2: Generate Similar Problems
      await generateSimilar(recognizedText);
    } catch (error: any) {
      console.error("Processing error:", error);
      setErrorMsg(error.message || "处理失败，请重试。");
    } finally {
      setIsProcessing(false);
      setStatusMsg("");
    }
  };

  const generateSimilar = async (text: string) => {
    setIsProcessing(true);
    setStatusMsg("正在为您举一反三，生成相似题型...");
    try {
      const ai = getAI();
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `你是一个资深的学科教师。请针对以下原题，生成3道考察相同知识点、难度相当、但具体数值或情境不同的相似题。
        
        要求：
        1. 使用 Markdown 格式输出。
        2. 每道题之间必须用 '---' 分隔。
        3. 包含题目内容和简要的解析思路。
        
        原题内容：
        ${text}`,
      });

      const result = response.text || "";
      const splitProblems = result.split('---').map(p => p.trim()).filter(p => p.length > 0);
      
      if (splitProblems.length === 0) {
        throw new Error("AI 生成题目失败，请点击重试。");
      }
      
      setSimilarProblems(splitProblems.slice(0, 3));
    } catch (error: any) {
      console.error("Generation error:", error);
      setErrorMsg(error.message || "生成相似题失败。");
    } finally {
      setIsProcessing(false);
      setStatusMsg("");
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
  };

  const handleDelete = (id: string) => {
    const updated = savedProblems.filter(p => p.id !== id);
    saveToLocal(updated);
  };

  const reset = () => {
    setImage(null);
    setRecognizedProblem(null);
    setSimilarProblems([]);
    setErrorMsg(null);
    setStatusMsg("");
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#1A1A1A] font-sans">
      {/* Header */}
      <header className="bg-white border-b border-[#E5E7EB] sticky top-0 z-30">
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
              扫描识别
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
              {/* Error Message */}
              {errorMsg && (
                <motion.div 
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="bg-red-50 border border-red-100 p-4 rounded-xl flex items-start gap-3 text-red-700"
                >
                  <AlertCircle className="w-5 h-5 mt-0.5 flex-shrink-0" />
                  <div className="flex-1">
                    <p className="font-medium text-sm">{errorMsg}</p>
                    <button 
                      onClick={reset}
                      className="mt-2 text-xs font-bold underline uppercase tracking-wider"
                    >
                      重试
                    </button>
                  </div>
                </motion.div>
              )}

              {/* Upload Area */}
              {!image && !isCameraOpen ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div 
                    onClick={startCamera}
                    className="border-2 border-dashed border-gray-300 rounded-2xl p-12 flex flex-col items-center justify-center bg-white hover:border-blue-400 hover:bg-blue-50/30 transition-all cursor-pointer group"
                  >
                    <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                      <Camera className="text-blue-600 w-8 h-8" />
                    </div>
                    <h2 className="text-lg font-semibold mb-1">相机扫描</h2>
                    <p className="text-gray-500 text-sm">直接拍照识别题目</p>
                  </div>

                  <div 
                    onClick={() => fileInputRef.current?.click()}
                    className="border-2 border-dashed border-gray-300 rounded-2xl p-12 flex flex-col items-center justify-center bg-white hover:border-blue-400 hover:bg-blue-50/30 transition-all cursor-pointer group"
                  >
                    <div className="w-16 h-16 bg-gray-50 rounded-full flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                      <Upload className="text-gray-600 w-8 h-8" />
                    </div>
                    <h2 className="text-lg font-semibold mb-1">图片上传</h2>
                    <p className="text-gray-500 text-sm">选择本地图片文件</p>
                    <input 
                      type="file" 
                      ref={fileInputRef} 
                      onChange={handleImageUpload} 
                      accept="image/*" 
                      className="hidden" 
                    />
                  </div>
                </div>
              ) : isCameraOpen ? (
                <div className="relative bg-black rounded-2xl overflow-hidden aspect-[4/3] shadow-2xl">
                  <video 
                    ref={videoRef} 
                    autoPlay 
                    playsInline 
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute bottom-6 left-0 right-0 flex justify-center items-center gap-8">
                    <button 
                      onClick={stopCamera}
                      className="w-12 h-12 rounded-full bg-white/20 backdrop-blur flex items-center justify-center text-white hover:bg-white/30 transition-colors"
                    >
                      <X className="w-6 h-6" />
                    </button>
                    <button 
                      onClick={capturePhoto}
                      className="w-16 h-16 rounded-full bg-white border-4 border-blue-600/30 flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-all"
                    >
                      <div className="w-12 h-12 rounded-full bg-blue-600 flex items-center justify-center">
                        <Camera className="text-white w-6 h-6" />
                      </div>
                    </button>
                    <div className="w-12 h-12" /> {/* Spacer */}
                  </div>
                  <canvas ref={canvasRef} className="hidden" />
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Preview & Recognition */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm relative">
                      <button 
                        onClick={reset}
                        className="absolute top-2 right-2 p-1.5 bg-white/80 backdrop-blur rounded-full border border-gray-200 hover:bg-gray-100 transition-colors z-10"
                      >
                        <X className="w-4 h-4" />
                      </button>
                      <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5" /> 原图预览
                      </h3>
                      <img src={image!} alt="Original" className="w-full rounded-lg object-contain max-h-[300px]" />
                    </div>

                    <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm flex flex-col min-h-[200px]">
                      <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" /> 识别结果
                      </h3>
                      {isProcessing && !recognizedProblem ? (
                        <div className="flex-1 flex flex-col items-center justify-center py-8">
                          <Loader2 className="w-8 h-8 text-blue-600 animate-spin mb-3" />
                          <p className="text-sm text-gray-500 font-medium">{statusMsg}</p>
                        </div>
                      ) : (
                        <div className="prose prose-sm max-w-none text-gray-800 flex-1 overflow-auto">
                          <ReactMarkdown>{recognizedProblem || "等待识别..."}</ReactMarkdown>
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
                          举一反三：相似题推荐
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
                            <p className="text-sm text-gray-500 font-medium">{statusMsg}</p>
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
