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
  const [aiProgress, setAiProgress] = useState("");
  const ffmpegRef = useRef<FFmpeg | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    load();
    // Initialize AI Worker
    workerRef.current = new Worker("/worker.js", {
      type: "module",
    });

    workerRef.current.onmessage = (e) => {
      const { status, message } = e.data;
      if (status === "loading" || status === "processing") {
        setAiProgress(message);
      } else if (status === "error") {
        setAiProgress(`خطأ في الذكاء الاصطناعي: ${message}`);
      }
    };

    return () => {
      workerRef.current?.terminate();
    };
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
    if (!video || !ffmpegRef.current) return;
    setProcessing(true);
    setStatus("جاري تحليل الفيديو...");
    setProgress(0);

    const ffmpeg = ffmpegRef.current;
    const name = video.name;
    const ext = name.split('.').pop();
    const inputName = `input.${ext}`;
    const outputName = `output.${ext}`;
    let finalInputName = inputName;

    await ffmpeg.writeFile(inputName, await fetchFile(video));

    // Optional: Merge audio first
    if (audio) {
      setStatus("جاري دمج الصوت الجديد...");
      const audioExt = audio.name.split('.').pop();
      const audioName = `audio.${audioExt}`;
      const mergedName = `merged.${ext}`;
      await ffmpeg.writeFile(audioName, await fetchFile(audio));

      await ffmpeg.exec([
        "-i", inputName,
        "-i", audioName,
        "-map", "0:v",
        "-map", "1:a",
        "-c:v", "copy",
        "-shortest",
        mergedName
      ]);
      finalInputName = mergedName;
    }

    // 1. Detect silence and get duration
    setStatus("جاري تحليل الفيديو والبحث عن الصمت...");
    let silenceData: string[] = [];
    let videoDuration = 0;

    const logHandler = ({ message }: { message: string }) => {
      // Capture silence data
      if (message.includes("silence_start") || message.includes("silence_end")) {
        silenceData.push(message);
      }
      // Capture duration during the same pass
      const durMatch = message.match(/Duration: ([\d:.]+)/);
      if (durMatch) {
        const parts = durMatch[1].split(':');
        videoDuration = parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseFloat(parts[2]);
      }
    };

    ffmpeg.on("log", logHandler);

    // We use a low threshold for silence detection
    await ffmpeg.exec([
      "-i", finalInputName,
      "-af", "silencedetect=noise=-30dB:d=0.5",
      "-f", "null",
      "-"
    ]);

    // Remove the listener immediately
    ffmpeg.off("log", logHandler);

    // 1.5 AI Repetition Detection
    setStatus("جاري تحليل الكلام وحذف التكرار...");
    setAiProgress("جاري استخراج الصوت للتحليل...");

    // Extract audio for AI (16kHz mono WAV)
    const voiceWav = "voice.wav";
    await ffmpeg.exec([
      "-i", finalInputName,
      "-ar", "16000",
      "-ac", "1",
      "-c:a", "pcm_s16le",
      voiceWav
    ]);
    const wavData = await ffmpeg.readFile(voiceWav);
    const wavBlob = new Blob([(wavData as any).buffer], { type: "audio/wav" });

    // Convert blob to Float32Array for Transformers.js
    const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
    const arrayBuffer = await wavBlob.arrayBuffer();
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
    const float32Array = audioBuffer.getChannelData(0);
    audioContext.close();

    // Send to worker
    const transcriptionPromise = new Promise<{ chunks: { text: string; timestamp: [number, number] }[] }>((resolve, reject) => {
      const worker = workerRef.current;
      if (!worker) return reject("Worker not initialized");

      const handleMessage = (e: MessageEvent) => {
        const { status, output, message } = e.data;
        if (status === "done") {
          worker.removeEventListener("message", handleMessage);
          resolve(output);
        } else if (status === "error") {
          worker.removeEventListener("message", handleMessage);
          reject(message);
        }
      };
      worker.addEventListener("message", handleMessage);
      worker.postMessage({ audio: float32Array, language: "arabic" });
    });

    const aiOutput = await transcriptionPromise;
    console.log("AI Transcription Result:", aiOutput);
    setAiProgress("جاري التعرف على التكرارات...");

    // Repetition detection algorithm
    const aiPauses: { start: number; end: number }[] = [];
    const chunks = aiOutput.chunks;

    console.log("--- AI Debug: Repetition Detection ---");
    for (let i = 0; i < chunks.length - 1; i++) {
      const current = chunks[i];
      const next = chunks[i + 1];

      const cleanText = (t: string) => t.trim().toLowerCase()
        .replace(/[.,!?;،؟]/g, "") // Added Arabic punctuation
        .replace(/[\u064B-\u065F]/g, ""); // Remove Arabic diacritics (tashkeel)
      const currentText = cleanText(current.text);
      const nextText = cleanText(next.text);

      // If current word is the same as next word and they are close in time
      if (currentText && nextText && currentText === nextText) {
        const timeDiff = next.timestamp[0] - current.timestamp[1];
        if (timeDiff < 2.0) { // If pause is less than 2 seconds, it's likely a stutter/correction
          console.log(`Detected Repetition: "${currentText}" at ${current.timestamp[0]}s -> ${next.timestamp[0]}s (Pause: ${timeDiff.toFixed(2)}s)`);
          aiPauses.push({
            start: current.timestamp[0],
            end: next.timestamp[0]
          });
        }
      }
    }
    console.log(`--- AI Debug: Found ${aiPauses.length} repetitions ---`);

    setAiProgress(`تم اكتشاف ${aiPauses.length} تكرار.`);

    // 2. Parse silence data
    setStatus("جاري قص الأجزاء الصامتة...");

    const pauses: { start: number; end: number }[] = [];
    let currentStart: number | null = null;

    silenceData.forEach(line => {
      const startMatch = line.match(/silence_start: ([\d.]+)/);
      const endMatch = line.match(/silence_end: ([\d.]+)/);

      if (startMatch) {
        currentStart = parseFloat(startMatch[1]);
      } else if (endMatch && currentStart !== null) {
        pauses.push({ start: currentStart, end: parseFloat(endMatch[1]) });
        currentStart = null;
      }
    });

    // Merge AI pauses into main pauses
    aiPauses.forEach(aiPause => {
      // Only add if not already covered by silence detection
      const exists = pauses.some(p => aiPause.start >= p.start && aiPause.end <= p.end);
      if (!exists) {
        pauses.push(aiPause);
      }
    });

    // Sort pauses by start time
    pauses.sort((a, b) => a.start - b.start);

    // Merge overlapping pauses
    const mergedPauses: { start: number; end: number }[] = [];
    if (pauses.length > 0) {
      let current = { ...pauses[0] };
      for (let i = 1; i < pauses.length; i++) {
        if (pauses[i].start <= current.end) {
          current.end = Math.max(current.end, pauses[i].end);
        } else {
          mergedPauses.push(current);
          current = { ...pauses[i] };
        }
      }
      mergedPauses.push(current);
    }

    const segments: { start: number; end: number }[] = [];
    let lastEnd = 0;

    mergedPauses.forEach(pause => {
      if (pause.start > lastEnd) {
        segments.push({ start: lastEnd, end: pause.start });
      }
      lastEnd = pause.end;
    });

    if (lastEnd < videoDuration) {
      segments.push({ start: lastEnd, end: videoDuration });
    }

    // Safety: ignore cuts if they result in 0 duration
    const totalOutputDuration = segments.reduce((sum, seg) => sum + (seg.end - seg.start), 0);
    if (segments.length === 0 || totalOutputDuration < 0.1) {
      setStatus("تنبيه: ناتج المعالجة فارغ، يرجى التحقق من الفيديو.");
      setAiProgress("فشل في استخراج مقاطع صالحة.");
      setProcessing(false);
      return;
    }

    setStatus(`جاري المعالجة النهائية لـ ${segments.length} مقطع...`);

    // Build the select filter
    let selectFilter = "";
    let selectAudioFilter = "";

    segments.forEach((seg, i) => {
      selectFilter += `between(t,${seg.start},${seg.end})`;
      selectAudioFilter += `between(t,${seg.start},${seg.end})`;
      if (i < segments.length - 1) {
        selectFilter += "+";
        selectAudioFilter += "+";
      }
    });

    setStatus("جاري معالجة الفيديو النهائي...");
    await ffmpeg.exec([
      "-i", finalInputName,
      "-vf", `select='${selectFilter}',setpts=N/FRAME_RATE/TB`,
      "-af", `aselect='${selectAudioFilter}',asetpts=N/SR/TB`,
      outputName
    ]);

    const data = await ffmpeg.readFile(outputName);
    const url = URL.createObjectURL(new Blob([(data as any).buffer], { type: `video/${ext}` }));

    setOutputVideo(url);
    setProcessing(false);
    setStatus("تمت المهمة بنجاح!");
  };

  const reset = () => {
    setVideo(null);
    setAudio(null);
    setOutputVideo(null);
    setStatus("");
    setProgress(0);
    setAiProgress("");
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
                        <div className="flex flex-col gap-4">
                          <div className="flex justify-between items-center text-sm">
                            <span className="text-blue-400 font-bold flex items-center gap-3">
                              <Loader2 size={20} className="animate-spin" />
                              {status}
                            </span>
                            <span className="text-zinc-400 bg-zinc-900 px-3 py-1 rounded-full font-mono">{progress}%</span>
                          </div>
                          {aiProgress && (
                            <div className="flex items-center gap-3 p-3 bg-purple-500/10 rounded-xl border border-purple-500/20">
                              <Zap size={16} className="text-purple-400" />
                              <span className="text-xs text-purple-300 font-medium">{aiProgress}</span>
                            </div>
                          )}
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

