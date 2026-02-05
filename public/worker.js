import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2';

// Skip local check to use CDN models
env.allowLocalModels = false;
env.useBrowserCache = true;

let transcriber = null;

self.onmessage = async (e) => {
  const { audio, language } = e.data;

  if (!transcriber) {
    self.postMessage({ status: 'loading', message: 'جاري تحميل نموذج الذكاء الاصطناعي (Whisper)...' });
    transcriber = await pipeline('automatic-speech-recognition', 'Xenova/whisper-base', {
      chunk_length_s: 30,
      stride_length_s: 5,
    });
    self.postMessage({ status: 'ready' });
  }

  if (audio) {
    self.postMessage({ status: 'processing', message: 'جاري تحليل الكلام...' });

    try {
      const output = await transcriber(audio, {
        language: language || 'arabic',
        task: 'transcribe',
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: 'word', // VERY IMPORTANT for repetition detection
      });

      self.postMessage({ status: 'done', output });
    } catch (error) {
      self.postMessage({ status: 'error', message: error.message });
    }
  }
};
