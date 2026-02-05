"use client";

import React, { useState, useRef, useEffect } from "react";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";
import {
  Upload,
  Trash2,
  Zap,
  Download,
  CheckCircle2,
  Loader2,
  Video,
  VolumeX,
  Play
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

export default function Home() {
  const [loaded, setLoaded] = useState(false);
  const [video, setVideo] = useState<File | null>(null);
  const [audio, setAudio] = useState<File | null>(null);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [outputVideo, setOutputVideo] = useState<string | null>(null);
  const ffmpegRef = useRef<FFmpeg | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    load();
  }, []);

  const load = async () => {
    if (ffmpegRef.current) return;
    ffmpegRef.current = new FFmpeg();
    const baseURL = "https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd";
    const ffmpeg = ffmpegRef.current;

    ffmpeg.on("log", ({ message }) => {
      console.log(message);
      if (message.includes("silencedetect")) {
        // Log specific silence detection info if needed
      }
    });

    ffmpeg.on("progress", ({ progress }) => {
      setProgress(Math.round(progress * 100));
    });

    await ffmpeg.load({
      coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm"),
    });
    setLoaded(true);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setVideo(file);
      setOutputVideo(null);
    }
  };

  const handleAudioChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setAudio(file);
    }
  };

  const removeSilence = async () => {
    if (!video) return;
    setProcessing(true);
    setStatus("جاري إرسال البيانات ومعالجتها على السيرفر المحلي...");
    setProgress(10); // Start progress

    try {
      const formData = new FormData();
      formData.append("video", video);
      if (audio) {
        formData.append("audio", audio);
      }

      // Simulate progress for a better experience while waiting for the API
      const progressInterval = setInterval(() => {
        setProgress(prev => (prev < 90 ? prev + 5 : prev));
      }, 1000);

      const response = await fetch("/api/process", {
        method: "POST",
        body: formData,
      });

      clearInterval(progressInterval);

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "فشلت المعالجة");
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);

      setOutputVideo(url);
      setProgress(100);
      setStatus("تمت المهمة بنجاح!");
    } catch (error: any) {
      console.error(error);
      setStatus(`حدث خطأ: ${error.message}`);
    } finally {
      setProcessing(false);
    }
  };

  const reset = () => {
    setVideo(null);
    setAudio(null);
    setOutputVideo(null);
    setStatus("");
    setProgress(0);
  };

  return (
    <div className="relative min-h-screen">
      {/* Background Decor */}
      <div className="fixed inset-0 grid-bg -z-10" />
      <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-500/10 blur-[120px] rounded-full -z-10" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-purple-500/10 blur-[120px] rounded-full -z-10" />

      <main className="max-w-6xl mx-auto px-6 py-16 w-full">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center mb-16 relative"
        >
          <div className="inline-flex items-center justify-center p-4 mb-8 glass rounded-3xl text-blue-500 floating">
            <Zap size={40} strokeWidth={2.5} />
          </div>
          <h1 className="text-6xl md:text-7xl font-extrabold mb-6 gradient-text tracking-tight">
            قاص الصمت الذكي
          </h1>
          <p className="text-zinc-400 text-xl max-w-2xl mx-auto leading-relaxed">
            اجعل محتواك أكثر احترافية وجاذبية من خلال إزالة لحظات الصمت تلقائياً بضغطة زر واحدة.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Left Side: Upload & Control */}
          <motion.div
            initial={{ opacity: 0, x: -30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.1 }}
            className="lg:col-span-7 space-y-8"
          >
            <div className="glass p-1">
              <div className="bg-zinc-950/40 rounded-[1.9rem] p-8">
                {!video ? (
                  <label className="flex flex-col items-center justify-center w-full aspect-video upload-area rounded-[1.5rem] cursor-pointer group bg-zinc-900/20">
                    <div className="flex flex-col items-center justify-center text-center px-4">
                      <div className="p-5 mb-6 glass rounded-2xl text-zinc-500 group-hover:text-blue-500 group-hover:scale-110 transition-all duration-500">
                        <Upload size={48} />
                      </div>
                      <h3 className="mb-3 text-2xl font-bold text-zinc-200">
                        اختر ملف فيديو
                      </h3>
                      <p className="text-zinc-500 max-w-[280px]">
                        اسحب وأفلت هنا أو اضغط للتصفح لبدء سحر المعالجة
                      </p>
                    </div>
                    <input type="file" className="hidden" accept="video/*" onChange={handleFileChange} />
                  </label>
                ) : (
                  <div className="space-y-8">
                    <div className="relative group rounded-2xl overflow-hidden glass-dark aspect-video border border-white/5 shadow-2xl">
                      <video
                        src={URL.createObjectURL(video)}
                        className="w-full h-full object-contain bg-black/40"
                        controls
                      />
                      <button
                        onClick={reset}
                        className="absolute top-6 right-6 p-3 bg-red-500/80 hover:bg-red-500 text-white rounded-xl backdrop-blur-xl shadow-2xl transition-all opacity-0 group-hover:opacity-100 scale-90 group-hover:scale-100"
                      >
                        <Trash2 size={24} />
                      </button>
                    </div>

                    <div className="space-y-4">
                      <div className="flex items-center justify-between p-5 glass-dark rounded-2xl border border-white/5">
                        <div className="flex items-center gap-4">
                          <div className="p-3 bg-blue-500/10 rounded-xl text-blue-500">
                            <Video size={24} />
                          </div>
                          <div>
                            <p className="text-zinc-200 font-bold truncate max-w-[240px]">
                              {video.name}
                            </p>
                            <p className="text-zinc-500 text-sm">
                              {(video.size / (1024 * 1024)).toFixed(2)} MB
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Audio Selection UI */}
                      <div className="p-5 glass-dark rounded-2xl border border-white/5 space-y-4">
                        <div className="flex items-center justify-between">
                          <h4 className="text-sm font-bold text-zinc-400">صوت مخصص (اختياري)</h4>
                          {audio && (
                            <button onClick={() => setAudio(null)} className="text-red-400 text-xs hover:underline">إزالة</button>
                          )}
                        </div>
                        {!audio ? (
                          <label className="flex items-center gap-3 p-3 bg-zinc-900/40 rounded-xl cursor-pointer hover:bg-zinc-800 transition-colors border border-dashed border-zinc-700">
                            <Upload size={18} className="text-zinc-400" />
                            <span className="text-sm text-zinc-400">اضغط لتبديل صوت الفيديو</span>
                            <input type="file" className="hidden" accept="audio/*" onChange={handleAudioChange} />
                          </label>
                        ) : (
                          <div className="flex items-center gap-3 p-3 bg-blue-500/5 rounded-xl border border-blue-500/20">
                            <div className="p-2 bg-blue-500/10 rounded-lg text-blue-500">
                              <VolumeX size={18} />
                            </div>
                            <span className="text-sm text-zinc-200 truncate">{audio.name}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {processing ? (
                      <div className="p-6 glass-dark rounded-2xl space-y-6 border border-blue-500/20">
                        <div className="flex justify-between items-center text-sm">
                          <span className="text-blue-400 font-bold flex items-center gap-3">
                            <Loader2 size={20} className="animate-spin" />
                            {status}
                          </span>
                          <span className="text-zinc-400 bg-zinc-900 px-3 py-1 rounded-full font-mono">{progress}%</span>
                        </div>
                        <div className="h-4 w-full bg-zinc-900/50 rounded-full overflow-hidden p-1">
                          <motion.div
                            className="h-full bg-linear-to-r from-blue-600 via-blue-400 to-blue-600 rounded-full loading-glow"
                            initial={{ width: 0 }}
                            animate={{ width: `${progress}%` }}
                            transition={{ type: "spring", bounce: 0, duration: 0.5 }}
                          />
                        </div>
                        <p className="text-center text-xs text-zinc-500 animate-pulse">
                          هذه العملية قد تستغرق بضع دقائق حسب حجم الفيديو وقوة جهازك
                        </p>
                      </div>
                    ) : (
                      <button
                        onClick={removeSilence}
                        disabled={!loaded}
                        className="w-full py-6 rounded-2xl bg-zinc-900 hover:bg-blue-600 text-white disabled:opacity-30 disabled:cursor-not-allowed font-bold text-xl flex items-center justify-center gap-3 glow-button border border-white/5 group"
                      >
                        {loaded ? (
                          <>
                            <VolumeX size={28} className="group-hover:scale-110 transition-transform" />
                            إزالة الصمت الآن
                          </>
                        ) : (
                          <>
                            <Loader2 size={28} className="animate-spin" />
                            جاري تحميل المحرك...
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </motion.div>

          {/* Right Side: Result */}
          <motion.div
            initial={{ opacity: 0, x: 30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.2 }}
            className="lg:col-span-5 h-full"
          >
            <div className="glass p-1 h-full">
              <div className="bg-zinc-950/40 rounded-[1.9rem] p-8 h-full flex flex-col">
                <div className="flex items-center justify-between mb-8">
                  <h2 className="text-3xl font-bold flex items-center gap-3">
                    <Play className="text-blue-500" fill="currentColor" size={28} />
                    المعاينة
                  </h2>
                  {outputVideo && (
                    <a
                      href={outputVideo}
                      download={`processed_${video?.name}`}
                      className="flex items-center gap-2 px-5 py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl transition-all text-sm font-bold shadow-lg shadow-blue-900/20 active:scale-95"
                    >
                      <Download size={20} />
                      تحميل
                    </a>
                  )}
                </div>

                <AnimatePresence mode="wait">
                  {outputVideo ? (
                    <motion.div
                      key="result"
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="space-y-8 flex-1 flex flex-col"
                    >
                      <div className="rounded-2xl overflow-hidden glass-dark aspect-video border border-white/5 shadow-2xl bg-black">
                        <video
                          src={outputVideo}
                          className="w-full h-full object-contain"
                          controls
                          autoPlay
                        />
                      </div>
                      <div className="p-6 rounded-2xl bg-green-500/5 border border-green-500/20 text-green-400 flex items-start gap-4">
                        <CheckCircle2 size={24} className="mt-1 shrink-0" />
                        <div>
                          <p className="font-bold text-lg mb-1">تمت العملية بنجاح!</p>
                          <p className="text-sm text-green-400/70">تم قص جميع اللحظات الصامتة بنجاح. يمكنك الآن مراجعة الفيديو أو تحميله.</p>
                        </div>
                      </div>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="placeholder"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="flex-1 flex flex-col items-center justify-center text-zinc-600 space-y-6 py-12"
                    >
                      <div className="p-8 rounded-full glass-dark text-zinc-500 floating">
                        <Video size={64} strokeWidth={1.5} />
                      </div>
                      <div className="text-center space-y-2">
                        <h4 className="text-zinc-400 font-bold text-lg">بانتظار الفيديو...</h4>
                        <p className="text-zinc-600 max-w-[200px] text-sm italic">
                          بمجرد انتهاء المعالجة، سيظهر الفيديو النهائي هنا للمعاينة والتحميل.
                        </p>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </motion.div>
        </div>

        <footer className="mt-24 text-center">
          <div className="inline-flex flex-col items-center gap-4">
            <div className="h-px w-24 bg-linear-to-r from-transparent via-zinc-800 to-transparent" />
            <p className="text-zinc-500 font-medium tracking-wide">
              مشغل بواسطة <span className="text-blue-500">Next.js</span> & <span className="text-purple-500">FFmpeg WASM</span>
            </p>
          </div>
        </footer>
      </main>
    </div>
  );
}

