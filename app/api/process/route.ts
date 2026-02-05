import { NextRequest, NextResponse } from "next/server";
import ffmpeg from "fluent-ffmpeg";
import { writeFile, mkdir, unlink } from "fs/promises";
import path from "path";
import { v4 as uuidv4 } from "uuid";
import fs from "fs";

// Configure paths
const TMP_DIR = path.join(process.cwd(), "tmp");

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const videoFile = formData.get("video") as File;
    const audioFile = formData.get("audio") as File | null;

    if (!videoFile) {
      return NextResponse.json({ error: "Missing video file" }, { status: 400 });
    }

    // Ensure tmp directory exists
    if (!fs.existsSync(TMP_DIR)) {
      await mkdir(TMP_DIR);
    }

    const sessionId = uuidv4();
    const videoExt = path.extname(videoFile.name) || ".mp4";
    const audioExt = audioFile ? (path.extname(audioFile.name) || ".mp3") : "";

    const videoPath = path.join(TMP_DIR, `${sessionId}_input${videoExt}`);
    const audioPath = audioFile ? path.join(TMP_DIR, `${sessionId}_audio${audioExt}`) : null;
    const mergedPath = path.join(TMP_DIR, `${sessionId}_merged${videoExt}`);
    const outputPath = path.join(TMP_DIR, `${sessionId}_output${videoExt}`);

    // Save files to tmp
    await writeFile(videoPath, Buffer.from(await videoFile.arrayBuffer()));
    if (audioFile && audioPath) {
      await writeFile(audioPath, Buffer.from(await audioFile.arrayBuffer()));
    }

    // Process using fluent-ffmpeg
    return new Promise<NextResponse>((resolve, reject) => {
      let currentInput = videoPath;

      const finishProcessing = (processedInput: string) => {
        // Detect silence and cut
        const silenceData: { start: number; end: number }[] = [];

        ffmpeg(processedInput)
          .audioFilters("silencedetect=noise=-30dB:d=0.5")
          .format("null")
          .on("start", (cmd) => console.log("Starting silence detection with command:", cmd))
          .on("stderr", (line: string) => {
            const startMatch = line.match(/silence_start: ([\d.]+)/);
            const endMatch = line.match(/silence_end: ([\d.]+)/);
            if (startMatch) {
              silenceData.push({ start: parseFloat(startMatch[1]), end: -1 });
            } else if (endMatch && silenceData.length > 0) {
              silenceData[silenceData.length - 1].end = parseFloat(endMatch[1]);
            }
          })
          .on("end", async () => {
            console.log("Silence detection completed. Found pauses:", silenceData.length);
            // Get duration
            ffmpeg.ffprobe(processedInput, async (err, metadata) => {
              if (err) {
                console.error("FFprobe error:", err);
                resolve(NextResponse.json({ error: "Failed to get video duration" }, { status: 500 }));
                return;
              }
              const duration = metadata.format.duration || 0;
              console.log("Video duration:", duration);

              // Calculate non-silent segments
              const segments: { start: number; end: number }[] = [];
              let lastEnd = 0;
              silenceData.forEach((s) => {
                if (s.start > lastEnd) {
                  segments.push({ start: lastEnd, end: s.start });
                }
                lastEnd = s.end;
              });
              if (lastEnd < duration) {
                segments.push({ start: lastEnd, end: duration });
              }

              if (segments.length === 0) {
                console.log("No silence found to trim.");
                resolve(NextResponse.json({ error: "No silence found to trim" }, { status: 400 }));
                return;
              }

              console.log(`Clipping into ${segments.length} segments.`);

              // Build filter
              let selectFilter = segments.map(s => `between(t,${s.start},${s.end})`).join("+");

              ffmpeg(processedInput)
                .videoFilters([
                  `select='${selectFilter}'`,
                  "setpts=N/FRAME_RATE/TB"
                ])
                .audioFilters([
                  `aselect='${selectFilter}'`,
                  "asetpts=N/SR/TB"
                ])
                .output(outputPath)
                .on("start", (cmd) => console.log("Starting final trimming with command:", cmd))
                .on("end", async () => {
                  console.log("Processing finished. Sending file...");
                  const outputBuffer = fs.readFileSync(outputPath);

                  // Cleanup
                  try {
                    if (fs.existsSync(videoPath)) await unlink(videoPath);
                    if (audioPath && fs.existsSync(audioPath)) await unlink(audioPath);
                    if (fs.existsSync(mergedPath)) await unlink(mergedPath);
                    if (fs.existsSync(outputPath)) await unlink(outputPath);
                    console.log("Temporary files cleaned up.");
                  } catch (e) {
                    console.error("Cleanup error:", e);
                  }

                  resolve(new NextResponse(outputBuffer, {
                    headers: {
                      "Content-Type": `video/${videoExt.replace(".", "")}`,
                      "Content-Disposition": `attachment; filename="processed_${videoFile.name}"`,
                    },
                  }));
                })
                .on("error", (err, stdout, stderr) => {
                  console.error("Trimming error:", err.message);
                  console.error("FFmpeg stderr:", stderr);
                  resolve(NextResponse.json({ error: `Trimming failed: ${err.message}` }, { status: 500 }));
                })
                .run();
            });
          })
          .on("error", (err, stdout, stderr) => {
            console.error("Silence detect error:", err.message);
            console.error("FFmpeg stderr:", stderr);
            resolve(NextResponse.json({ error: `Silence detection failed: ${err.message}` }, { status: 500 }));
          })
          .output("NUL")
          .run();
      };

      if (audioPath) {
        // Merge audio first
        console.log("Starting audio merge...");
        ffmpeg(videoPath)
          .input(audioPath)
          .outputOptions(["-map 0:v", "-map 1:a", "-c:v copy", "-shortest"])
          .on("start", (cmd) => console.log("Spawned FFmpeg with command:", cmd))
          .on("end", () => {
            console.log("Audio merge completed.");
            finishProcessing(mergedPath);
          })
          .on("error", (err, stdout, stderr) => {
            console.error("Merge error:", err.message);
            console.error("FFmpeg stderr:", stderr);
            resolve(NextResponse.json({ error: `Audio merge failed: ${err.message}` }, { status: 500 }));
          })
          .save(mergedPath);
      } else {
        finishProcessing(videoPath);
      }
    });

  } catch (error) {
    console.error("API error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
