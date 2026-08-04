"use client";

import { useMemo, useState, useEffect } from "react";
import { getSavedWordList, saveWordList, parseCommaSeparatedWords } from "@/lib/wordLists";
import { API_BASE_URL } from "@/lib/config";
import { Button } from "@/components/ui/button";
import { ArrowUpIcon, Loader2, Save } from "lucide-react";

interface VideoUploadProps {
  onAnalysisComplete: (
    words: any[],
    serverFilename: string,
    videoPreviewUrl: string
  ) => void;
}

// Only the video formats we advertise. Checked on the client for instant
// feedback; the backend enforces the same set as the real guard.
const ACCEPTED_VIDEO_EXTENSIONS = [".mp4", ".mov"];

function isSupportedVideo(file: File) {
  return ACCEPTED_VIDEO_EXTENSIONS.some((ext) =>
    file.name.toLowerCase().endsWith(ext)
  );
}

export default function VideoUpload({ onAnalysisComplete }: VideoUploadProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [wordListInput, setWordListInput] = useState("");
  const parsedWords = useMemo(
    () => parseCommaSeparatedWords(wordListInput),
    [wordListInput]
  );

  const [language, setLanguage] = useState("en");

  const [isUploading, setIsUploading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  // Real % while the video uploads; then an indeterminate "processing" phase
  // for transcription/detection (which the backend can't report granularly).
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadPhase, setUploadPhase] = useState<"uploading" | "processing" | null>(null);

  const [isSavingWordList, setIsSavingWordList] = useState(false);
  const [wordListSaveMessage, setWordListSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    async function loadSavedList() {
      try {
        const savedList = await getSavedWordList();

        if (savedList?.words?.length) {
          setWordListInput(savedList.words.join(", "));
          // setWordListSaveMessage("Saved word list loaded.");
        }

        if (savedList?.language) {
          setLanguage(savedList.language);
        }
      } catch (error: any) {
        console.log("Failed to load saved word list:", {
          message: error?.message,
          details: error?.details,
          hint: error?.hint,
          code: error?.code,
          raw: error,
        });
      }
    }

    loadSavedList();
  }, []);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.files && event.target.files[0]) {
      const file = event.target.files[0];
      if (!isSupportedVideo(file)) {
        setStatusMessage("Error: Unsupported file type. Please upload an MP4 or MOV video.");
        return;
      }
      setSelectedFile(file);
      setStatusMessage(null);
    }
  };

  const handleDragOver = (event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(false);

    if (event.dataTransfer.files && event.dataTransfer.files[0]) {
      const file = event.dataTransfer.files[0];
      if (!isSupportedVideo(file)) {
        setStatusMessage("Error: Unsupported file type. Please upload an MP4 or MOV video.");
        return;
      }
      setSelectedFile(file);
      setStatusMessage(null);
    }
  };

  const handleSaveWordList = async () => {
    if (parsedWords.length === 0) {
      setWordListSaveMessage("Enter at least one word before saving.");
      return;
    }

    setIsSavingWordList(true);
    setWordListSaveMessage(null);

    try {
      await saveWordList(parsedWords, language);
      setWordListSaveMessage("Word list saved successfully.");
    } catch (error: any) {
      console.log("Failed to save word list:", {
        message: error?.message,
        details: error?.details,
        hint: error?.hint,
        code: error?.code,
        raw: error,
      });

      setWordListSaveMessage(
        error?.message
          ? `Could not save word list: ${error.message}`
          : "Could not save word list."
      );
    } finally {
      setIsSavingWordList(false);
    }
  };

  const handleUpload = async () => {
    if (!selectedFile) return;

    setIsUploading(true);
    setStatusMessage(null);
    setUploadPhase("uploading");
    setUploadProgress(0);

    const formData = new FormData();
    formData.append("file", selectedFile);
    formData.append("wordList", JSON.stringify(parsedWords));
    formData.append("language", language);

    try {
      // Use XHR instead of fetch so we can report real upload progress.
      const data = await new Promise<any>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", `${API_BASE_URL}/api/process-video`);

        // Real % as the video bytes upload.
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            setUploadProgress(Math.round((event.loaded / event.total) * 100));
          }
        };

        // Upload finished -> server is now transcribing/detecting, which we
        // can't measure, so switch to an indeterminate "processing" state.
        xhr.upload.onload = () => setUploadPhase("processing");

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            try {
              resolve(JSON.parse(xhr.responseText));
            } catch {
              reject(new Error("Invalid server response"));
            }
          } else {
            reject(new Error(`Server error: ${xhr.status}`));
          }
        };
        xhr.onerror = () => reject(new Error("Network error"));

        xhr.send(formData);
      });

      console.log("Processing Results:", data);

      if (data.words) {
        setStatusMessage("Success! Found words. Loading results...");

        setTimeout(() => {
          const localPreviewUrl = URL.createObjectURL(selectedFile);

          onAnalysisComplete(
            data.words,
            data.filename,
            data.videoUrl ?? localPreviewUrl
          );
        }, 1000);
      } else {
        setStatusMessage("Processing complete, but no transcript returned.");
      }
    } catch (error) {
  console.error("Upload failed:", error);

  setStatusMessage(
    "Server is waking up. Please wait 10–20 seconds, then try uploading again."
  );
} finally {
  setIsUploading(false);
}
  };

  return (
    <div className="w-full max-w-2xl px-3 sm:px-4 flex flex-col gap-6">
      {/* Word List Input */}
      <div className="p-4 border border-foreground/10 rounded-lg bg-foreground/5">
        <label className="block text-sm font-semibold mb-2">
          Custom Word List
        </label>

        <textarea
          value={wordListInput}
          onChange={(event) => {
            setWordListInput(event.target.value);
            setWordListSaveMessage(null);
          }}
          placeholder="Enter words separated by commas, e.g. test, secret, private name"
          className="w-full min-h-28 rounded-md border border-foreground/20 bg-transparent px-3 py-2 text-sm outline-none focus:border-blue-500"
          disabled={isUploading}
        />

        <p className="text-xs opacity-60 mt-2">
          Leave blank to use the default blacklist.
        </p>

        <div className="mt-4">
          <label className="block text-sm font-semibold mb-2">
            Language
          </label>
          <select
            value={language}
            onChange={(event) => setLanguage(event.target.value)}
            disabled={isUploading}
            className="w-full rounded-md border border-foreground/20 bg-background px-3 py-2 text-sm outline-none focus:border-blue-500"
          >
            <option value="en">English</option>
            <option value="es">Spanish</option>
            <option value="fr">French</option>
            <option value="de">German</option>
          </select>
          <p className="text-xs opacity-60 mt-2">
            For non-English audio, provide a word list in that language.
          </p>
        </div>

        {/* {parsedWords.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-medium opacity-70 mb-2">
              Words to detect:
            </p>

            <div className="flex flex-wrap gap-2">
              {parsedWords.map((word) => (
                <span
                  key={word}
                  className="px-2 py-1 rounded-full bg-blue-500/10 border border-blue-500/20 text-xs"
                >
                  {word}
                </span>
              ))}
            </div>
          </div>
        )} */}

        <Button
          type="button"
          variant="secondary"
          onClick={handleSaveWordList}
          disabled={isUploading || isSavingWordList || parsedWords.length === 0}
          className="mt-4 inline-flex items-center gap-2"
        >
          {isSavingWordList ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Saving...
            </>
          ) : (
            <>
              <Save className="h-4 w-4" />
              Save Word List
            </>
          )}
        </Button>
        {wordListSaveMessage && (
          <p
            className={`mt-3 text-sm ${
              wordListSaveMessage.includes("successfully")
                ? "text-green-600 dark:text-green-400"
                : "text-red-600 dark:text-red-400"
            }`}
          >
            {wordListSaveMessage}
          </p>
        )}
      </div>

      {/* Upload Zone */}
      <div
        className={`flex flex-col items-center justify-center w-full h-64 border-2 border-dashed rounded-lg cursor-pointer transition-all duration-200
        ${
          isDragging
            ? "border-blue-500 bg-blue-500/10"
            : "border-foreground/30 hover:border-foreground/50 hover:bg-foreground/5"
        }`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <label
          htmlFor="dropzone-file"
          className="flex flex-col items-center justify-center w-full h-full"
        >
          <div className="flex flex-col items-center justify-center pt-5 pb-6 text-center">
            <svg
              className={`w-10 h-10 mb-4 transition-opacity ${
                isDragging
                  ? "text-blue-500 opacity-100"
                  : "text-foreground opacity-50"
              }`}
              aria-hidden="true"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 20 16"
            >
              <path
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M13 13h3a3 3 0 0 0 0-6h-.025A5.56 5.56 0 0 0 16 6.5 5.5 5.5 0 0 0 5.207 5.021C5.137 5.017 5.071 5 5 5a4 4 0 0 0 0 8h2.167M10 15V6m0 0L8 8m2-2 2 2"
              />
            </svg>

            <p className="mb-2 text-sm opacity-90">
              <span className="font-semibold">Click to upload</span> or drag
              and drop
            </p>

            <p className="text-xs opacity-60">MP4, MOV (MAX. 1GB)</p>
          </div>

          <input
            id="dropzone-file"
            type="file"
            className="hidden"
            accept=".mp4,.mov,video/mp4,video/quicktime"
            onChange={handleFileChange}
            disabled={isUploading}
          />
        </label>
      </div>

      {/* Show a file-type rejection here when nothing is selected yet
          (the status banner below only renders once a file is chosen). */}
      {!selectedFile && statusMessage && (
        <div className="p-3 rounded-lg text-sm text-center bg-red-500/10 text-red-600 border border-red-500/20">
          {statusMessage}
        </div>
      )}

      {/* Selected File Feedback & Action Button */}
      {selectedFile && (
        <div className="flex flex-col gap-4 animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="p-4 border border-green-500/50 rounded-lg flex items-center justify-between bg-green-500/10">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-green-600 dark:text-green-400 font-medium">
                Selected:
              </span>
              <span className="text-sm opacity-90 truncate max-w-[200px]">
                {selectedFile.name}
              </span>
            </div>

            <span className="text-xs opacity-60">
              {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB
            </span>
          </div>

          <Button
            type="button"
            onClick={handleUpload}
            disabled={isUploading}
            size="lg"
            className="w-full bg-blue-600 text-white hover:bg-blue-700 disabled:bg-blue-400 disabled:text-white"
          >
            {isUploading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-white" />
                {uploadPhase === "uploading"
                  ? `Uploading ${uploadProgress}%`
                  : "Analyzing..."}
              </>
            ) : (
              <>
                <ArrowUpIcon className="mr-2 h-4 w-4 text-white" />
                Process Video
              </>
            )}
          </Button>

          {/* Real progress bar while the video uploads. */}
          {isUploading && uploadPhase === "uploading" && (
            <div className="w-full h-2 rounded-full bg-foreground/10 overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-200"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          )}

          {statusMessage && (
            <div
              className={`p-3 rounded-lg text-sm text-center ${
                statusMessage.startsWith("Error")
                  ? "bg-red-500/10 text-red-600 border border-red-500/20"
                  : "bg-blue-500/10 border border-blue-500/20"
              }`}
            >
              {statusMessage}
            </div>
          )}
        </div>
      )}
    </div>
  );
}