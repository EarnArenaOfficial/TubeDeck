export function FormatGuide() {
  return (
    <>
      <section id="formats" className="py-14 border-t border-slate-200 bg-slate-50">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="max-w-2xl space-y-2">
            <h2 className="font-display text-2xl font-semibold text-slate-900">
              Format Capabilities
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Every file is extracted directly from YouTube media streams and processed with
              FFmpeg for broad playback compatibility.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-2">
            <div className="space-y-2.5 md:pr-6 md:border-r md:border-slate-200">
              <h3 className="font-display text-base font-semibold text-slate-900">
                01. MP3 Audio Extraction
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Transcodes the highest-bitrate audio track into standard LAME MP3 at 320 kbps,
                192 kbps, or 128 kbps with optional ID3 title and channel metadata.
              </p>
            </div>

            <div className="space-y-2.5 md:pr-6 md:border-r md:border-slate-200">
              <h3 className="font-display text-base font-semibold text-slate-900">
                02. MP4 Video Muxing
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Automatically pairs crisp 1080p, 720p, 480p, or 360p video streams with AAC audio
                into a single MP4 container ready for desktop, mobile, and editing tools.
              </p>
            </div>

            <div className="space-y-2.5">
              <h3 className="font-display text-base font-semibold text-slate-900">
                03. Flexible Link Support
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Accepts standard watch URLs, shortened youtu.be links, YouTube Shorts, live
                archives, and YouTube Music track links without manual trimming.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section id="guide" className="py-12 border-t border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
          <div className="space-y-2">
            <h2 className="font-display text-xl font-semibold text-slate-900">
              How to download in three steps
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed max-w-md">
              Copy any public YouTube link, inspect its formats, pick MP3 or MP4, and save the
              processed file straight to your downloads folder.
            </p>
          </div>
          <ol className="space-y-3 text-sm text-slate-700">
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-red-600 pt-0.5 tabular-nums">
                01
              </span>
              <span>
                Paste the YouTube video URL into the input bar and click Inspect Video.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-red-600 pt-0.5 tabular-nums">
                02
              </span>
              <span>
                Switch between MP3 Audio and MP4 Video, then choose your target bitrate or
                resolution.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-red-600 pt-0.5 tabular-nums">
                03
              </span>
              <span>
                Click Download and wait a few moments while the stream downloads and muxes.
              </span>
            </li>
          </ol>
        </div>
      </section>
    </>
  );
}
