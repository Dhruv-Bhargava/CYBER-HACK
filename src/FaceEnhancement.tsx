import { useEffect, useState } from 'react';
import './face-comparison.css';
import { api, type AiIllustration, type Analysis, type Candidate, type FaceEnhancement, type GeminiHandoff, type GeminiImportedImage } from './api';

export default function CrossCameraFaceReview({ analyses, initialCandidateId }: { analyses: Analysis[]; initialCandidateId?: string }) {
  const [ids, setIds] = useState<string[]>(initialCandidateId ? [initialCandidateId] : []);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<FaceEnhancement | null>(null);
  const sources = analyses.filter((item) =>
    item.status === 'completed' && item.candidates.some((crop) => crop.trackId > 0),
  );
  const selected = sources.flatMap((item) => item.candidates.filter((crop) => ids.includes(crop.id)));
  const ready = selected.length >= 4 && selected.length <= 5;

  function toggle(crop: Candidate) {
    setIds(ids.includes(crop.id) ? ids.filter((id) => id !== crop.id) : [...ids, crop.id]);
    setConfirmed(false);
    setResult(null);
    setError('');
  }

  async function combine() {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setResult(await api.enhanceFaces(selected.map((crop) => crop.id)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Face enhancement failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel intake-panel cross-camera-review">
      <h2>Best face from 4–5 frames</h2>
      <p>Choose four or five frames of the same person from one clip or several clips. Pick one person track per clip.</p>
      {sources.map((item) => (
        <details key={item.id}>
          <summary title={item.clipName}>
            <span className="cross-camera-source-name">{item.clipName}</span>
            <small>{item.transactionTime} · {item.candidates.length} face crops</small>
          </summary>
          <div className="cross-camera-crops">
            {item.candidates.filter((crop) => crop.trackId > 0).map((crop) => {
              const checked = ids.includes(crop.id);
              const otherTrack = selected.some((other) => other.clipId === crop.clipId &&
                (other.trackId !== crop.trackId || other.analysisId !== crop.analysisId));
              return (
                <label key={crop.id} className="cross-camera-crop" data-selected={checked}>
                  <img src={crop.imageUrl} alt={`Track ${crop.trackId} at ${crop.timeLabel}`} loading="lazy" />
                  <span><input type="checkbox" checked={checked} onChange={() => toggle(crop)}
                    disabled={busy || (!checked && (otherTrack || selected.length >= 5))} /> Track {crop.trackId} · {crop.timeLabel}</span>
                </label>
              );
            })}
          </div>
        </details>
      ))}
      {!sources.length && <p>Complete footage analysis to see tracks with visible face crops.</p>}
      {selected.length > 0 && (
        <div className="cross-camera-crops">
          {selected.map((crop) => (
            <figure key={crop.id} className="cross-camera-selected">
              <img src={crop.imageUrl} alt={`Selected track ${crop.trackId}`} />
              <figcaption>
                <a href={`/api/clips/${crop.clipId}/video#t=${crop.time}`} target="_blank" rel="noreferrer" title={sources.find((item) => item.id === crop.analysisId)?.clipName}>
                  Video dekhein · {crop.timeLabel}
                </a>
                {result?.frameScores.find((item) => item.id === crop.id)?.score != null &&
                  <small> · {result.frameScores.find((item) => item.id === crop.id)?.score}/100</small>}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      <label className="cross-camera-confirm">
        <input type="checkbox" checked={confirmed && ready} disabled={!ready || busy}
          onChange={(event) => setConfirmed(event.target.checked)} /> I confirm these frames show the same person.
      </label>
      <div>
        <button className="button button-compact cross-camera-action" type="button" disabled={!ready || !confirmed || busy}
          onClick={() => void combine()}>{busy ? 'Aligning and scoring frames…' : 'Generate best face image'}</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {result && <FaceResult result={result} sources={sources} />}
    </section>
  );
}


function FaceResult({ result, sources }: { result: FaceEnhancement; sources: Analysis[] }) {
  const frames = result.sourceFrames ?? result.sources;
  return (
    <figure className="cross-camera-result">
      {result.fused && result.bestOriginal ? (
        <div className="face-result-comparison">
          <figure><img src={result.bestOriginal.imageUrl} alt="Highest-scoring original face crop" />
            <figcaption>Best original · {result.bestOriginalScore}/100 · {result.bestOriginal.timeLabel}</figcaption>
          </figure>
          <figure><img src={result.imageUrl} alt="Multi-frame face picture for review" />
            <figcaption>Combined · {result.quality.score}/100</figcaption>
          </figure>
        </div>
      ) : <img src={result.imageUrl} alt={result.fused ? 'Multi-frame enhanced crop' : 'Best original face crop'} />}
      <figcaption>
        <strong>{result.fused ? `Combined from ${frames.length} frames` : 'Best original crop'} · {result.quality.score}/100</strong>
        {result.fallbackReason && <p>{result.fallbackReason}</p>}
        {result.nearbyFusion && <p>Aligned nearby source frames around a selected crop. Review image.</p>}
        <p>Best original {result.bestOriginalScore}/100. Quality estimates how usable the image is for face comparison.</p>
        {result.quality.metrics && <p>
          Sharpness {result.quality.metrics.sharpness} · Lighting {result.quality.metrics.illumination} ·
          Pose {result.quality.metrics.pose} · Size {result.quality.metrics.faceSize} ·
          Detector confidence {result.quality.metrics.confidence}
        </p>}
        <details>
          <summary>How the score works</summary>
          <p>Sharpness 32%, lighting 22%, pose 20%, face size 14%, and detector confidence 12%. Possible occlusion reduces the score.</p>
        </details>
        {result.quality.flags.length > 0 && <p>{result.quality.flags.join(' · ')}</p>}
        <a href={result.imageUrl} download="drishti-final-face.png">Download final image</a>
        <ul>{frames.map((source) => (
          <li key={`${source.clipId}:${source.time}`}>{sources.find((item) => item.id === source.analysisId)?.clipName ?? 'Source video'} · <a href={`/api/clips/${source.clipId}/video#t=${source.time}`} target="_blank" rel="noreferrer">{source.timeLabel}</a> · Track {source.trackId}</li>
        ))}</ul>
      </figcaption>
    </figure>
  );
}

export function TrackFacePicture({ analysis, frames, onResult }: { analysis: Analysis; frames: Candidate[]; onResult?: (result: FaceEnhancement) => void }) {
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<FaceEnhancement | null>(null);
  const [aiIds, setAiIds] = useState<string[]>(() => [...frames].sort((a, b) => b.score - a.score).slice(0, 4).map((frame) => frame.id));
  const [cloudConsent, setCloudConsent] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiResult, setAiResult] = useState<AiIllustration | null>(null);
  const [geminiIds, setGeminiIds] = useState<string[]>(() => [...frames].sort((a, b) => b.score - a.score).slice(0, 2).map((frame) => frame.id));
  const [geminiConsent, setGeminiConsent] = useState(false);
  const [geminiPrepared, setGeminiPrepared] = useState<GeminiHandoff | null>(null);
  const [geminiResult, setGeminiResult] = useState<GeminiImportedImage | null>(null);
  const [geminiResultSource, setGeminiResultSource] = useState<'auto' | 'manual'>('manual');
  const [geminiBusy, setGeminiBusy] = useState(false);
  const [geminiError, setGeminiError] = useState('');
  const [geminiMessage, setGeminiMessage] = useState('');
  const [geminiJobId, setGeminiJobId] = useState('');
  const geminiFrames = [...frames].sort((a, b) => b.score - a.score).slice(0, 8);
  const track = String(frames[0].trackId).padStart(2, '0');
  const scope = frames.every((frame) => frame.reviewStatus === 'selected') ? 'marked' : 'available';

  useEffect(() => {
    if (!geminiJobId) return;
    let stopped = false;
    const poll = async () => {
      try {
        const job = await api.getGeminiAutomation(geminiJobId);
        if (stopped) return;
        setGeminiMessage(job.message);
        if (job.stage === 'completed' && job.imageUrl) {
          setGeminiResult({ imageUrl: job.imageUrl, label: job.label ?? 'AI GENERATED', sourceCandidateIds: geminiIds, sourceVerified: false });
          setGeminiResultSource('auto');
          setGeminiJobId(''); setGeminiBusy(false);
        } else if (job.stage === 'failed') {
          setGeminiError(job.message); setGeminiJobId(''); setGeminiBusy(false);
        }
      } catch (cause) {
        if (!stopped) { setGeminiError(cause instanceof Error ? cause.message : 'Gemini status nahi mila.'); setGeminiJobId(''); setGeminiBusy(false); }
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 2000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [geminiJobId]);

  async function generate() {
    setBusy(true);
    setResult(null);
    setError('');
    try {
      const picture = await api.enhanceFaces(frames.map((frame) => frame.id), true);
      setResult(picture);
      onResult?.(picture);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not generate the review picture.');
    } finally {
      setBusy(false);
    }
  }

  function toggleAiFrame(id: string) {
    setAiIds((current) => current.includes(id) ? current.filter((item) => item !== id) : current.length < 4 ? [...current, id] : current);
    setAiResult(null);
  }

  async function generateAi() {
    setAiBusy(true);
    setAiError('');
    setAiResult(null);
    try {
      setAiResult(await api.generateAiIllustration(aiIds));
    } catch (cause) {
      setAiError(cause instanceof Error ? cause.message : 'AI image nahi ban saki.');
    } finally {
      setAiBusy(false);
    }
  }

  async function startGemini() {
    setGeminiBusy(true);
    setGeminiError('');
    setGeminiPrepared(null);
    setGeminiResult(null);
    try {
      const prepared = await api.openGeminiHandoff(geminiIds);
      setGeminiPrepared(prepared);
      setGeminiMessage(prepared.opened ? 'Gemini aapke default browser mein khul gaya.' : 'Browser nahi khula. Neeche Gemini link par click karein.');
    } catch (cause) {
      setGeminiError(cause instanceof Error ? cause.message : 'Gemini handoff taiyar nahi hua.');
    } finally { setGeminiBusy(false); }
  }

  async function automateGemini() {
    setGeminiBusy(true); setGeminiError(''); setGeminiMessage(''); setGeminiResult(null);
    try {
      const job = await api.startGeminiAutomation(geminiIds);
      setGeminiJobId(job.jobId);
      setGeminiMessage(`${job.browser} browser khul raha hai. Login zaroori ho to wahan karein.`);
    } catch (cause) {
      setGeminiError(cause instanceof Error ? cause.message : 'Browser automation shuru nahi hui.');
      setGeminiBusy(false);
    }
  }

  async function importGemini(file?: File) {
    if (!file || !geminiPrepared) return;
    setGeminiError('');
    try {
      setGeminiResult(await api.importGeminiImage(geminiPrepared.sourceCandidateIds, file));
      setGeminiResultSource('manual');
    } catch (cause) {
      setGeminiError(cause instanceof Error ? cause.message : 'Image import nahi hui.');
    }
  }

  function changeGeminiFrames(next: string[]) {
    setGeminiIds(next);
    setGeminiConsent(false);
    setGeminiPrepared(null);
    setGeminiResult(null);
    setGeminiMessage('');
    setGeminiJobId('');
  }

  return (
    <section className="track-face-picture" aria-label="Best picture for this track">
      <h3>Best picture for Track {track}</h3>
      <p>{frames.length} {scope} {frames.length === 1 ? 'frame' : 'frames'} for review</p>
      <label className="cross-camera-confirm">
        <input type="checkbox" checked={confirmed} disabled={busy}
          onChange={(event) => setConfirmed(event.target.checked)} /> I confirm these frames show the same person.
      </label>
      <button type="button" className="button button-outline button-compact cross-camera-action" disabled={!confirmed || busy}
        onClick={() => void generate()}>{busy ? 'Checking frame quality…' : 'Generate best picture'}</button>
      {busy && <span className="sr-only" role="status">Checking frame quality</span>}
      {error && <p role="alert">{error}</p>}
      {result && <FaceResult result={result} sources={[analysis]} />}
      <div className="ai-illustration">
        <h4>AI tasveer (optional)</h4>
        <p>2–4 frames chunein. Inhe Cloudflare par bhejkar front aur side view ki AI illustration banegi. Side views AI ka andaaza hain; asli chehra ya pehchaan ka saboot nahi.</p>
        <div className="ai-frame-picker">{[...frames].sort((a, b) => b.score - a.score).slice(0, 8).map((frame) =>
          <label key={frame.id}><input type="checkbox" checked={aiIds.includes(frame.id)} disabled={aiBusy || (!aiIds.includes(frame.id) && aiIds.length >= 4)} onChange={() => toggleAiFrame(frame.id)} />
            <img src={frame.imageUrl} alt={`Original CCTV face at ${frame.timeLabel}`} loading="lazy" /><span>{frame.timeLabel}</span></label>)}</div>
        <label className="cross-camera-confirm"><input type="checkbox" checked={cloudConsent} disabled={aiBusy} onChange={(event) => setCloudConsent(event.target.checked)} />
          Main samajhta/samajhti hoon ki chune hue CCTV face frames Cloudflare ko bheje jayenge. AI tasveer evidence ya identity proof nahi hai.</label>
        <button type="button" className="button button-outline button-compact cross-camera-action" disabled={!confirmed || !cloudConsent || aiIds.length < 2 || aiBusy}
          onClick={() => void generateAi()}>{aiBusy ? 'AI tasveer ban rahi hai…' : 'AI illustration banayein'}</button>
        {aiError && <p role="alert">{aiError}</p>}
        {aiResult && <figure className="ai-generated-result"><img src={aiResult.imageUrl} alt="AI generated speculative face illustration, not CCTV evidence" />
          <figcaption><strong>AI GENERATED · CCTV evidence nahi</strong><p>Front aur side views AI ke anumaan hain. Original video frames hi jaanch ka source hain.</p>
            <a href={aiResult.imageUrl} download="drishti-ai-illustration-not-evidence.png">Label wali AI tasveer download karein</a></figcaption></figure>}
        <details className="gemini-browser-option"><summary>Gemini se tasveer banayein</summary>
          <p>2–8 frames chunein. Default browser ki alag window khulegi. Pehli baar login aap karenge; uske baad frames aur prompt automatically bhejne ki koshish hogi.</p>
          <div className="gemini-frame-selects">{geminiIds.map((id, index) => <div className="gemini-frame-choice" key={index}>
            <img src={frames.find((frame) => frame.id === id)?.imageUrl} alt={`Selected CCTV frame ${index + 1}`} />
            <label>Frame {index + 1}<select value={id} disabled={geminiBusy} onChange={(event) => {
              const next = [...geminiIds]; next[index] = event.target.value; changeGeminiFrames(next);
            }}>{geminiFrames.map((frame) => <option key={frame.id} value={frame.id} disabled={geminiIds.includes(frame.id) && frame.id !== id}>
              {frame.timeLabel} · Quality {Math.round(frame.score)}/100</option>)}</select></label>
            {geminiIds.length > 2 && <button type="button" disabled={geminiBusy} onClick={() => changeGeminiFrames(geminiIds.filter((_, position) => position !== index))}>Hataayein</button>}
          </div>)}</div>
          <button type="button" className="button button-outline button-compact" disabled={geminiBusy || geminiIds.length >= geminiFrames.length || geminiIds.length >= 8}
            onClick={() => { const next = geminiFrames.find((frame) => !geminiIds.includes(frame.id)); if (next) changeGeminiFrames([...geminiIds, next.id]); }}>+ Add frame</button>
          <label className="cross-camera-confirm"><input type="checkbox" checked={geminiConsent} disabled={geminiBusy} onChange={(event) => setGeminiConsent(event.target.checked)} />
            Main in selected face frames ko Gemini (Google) par upload karne ke liye sehmat hoon. Chat aur images Google account mein save ho sakte hain. AI image evidence ya identity proof nahi hai.</label>
          <button type="button" className="button button-outline button-compact cross-camera-action"
            disabled={!confirmed || !geminiConsent || geminiIds.length < 2 || new Set(geminiIds).size !== geminiIds.length || geminiBusy}
            onClick={() => void automateGemini()}>{geminiBusy ? 'Gemini par kaam ho raha hai…' : 'Frames auto upload karke banayein'}</button>
          {geminiMessage && <p role="status">{geminiMessage}</p>}
          <button type="button" className="button button-outline button-compact" disabled={!confirmed || !geminiConsent || geminiBusy}
            onClick={() => void startGemini()}>Manual handoff kholein</button>
          {geminiPrepared && <div className="gemini-handoff-steps"><p>1. <a href={api.geminiFramesZipUrl(geminiPrepared.sourceCandidateIds)} download>Selected frames aur prompt ka ZIP download karein</a>, phir ZIP se JPG files nikalein.</p>
            <p>2. <a href="https://gemini.google.com/images" target="_blank" rel="noreferrer">Gemini</a> mein JPG frames upload karein aur neeche wala prompt paste karein.</p>
            <textarea readOnly value={geminiPrepared.prompt} aria-label="Gemini image prompt" rows={5} /><button type="button" onClick={() => void navigator.clipboard.writeText(geminiPrepared.prompt).then(() => setGeminiMessage('Prompt copy ho gaya.')).catch(() => setGeminiError('Prompt ko manually select karke copy karein.'))}>Prompt copy karein</button>
            <p>3. Gemini se bani image download karke yahan import karein.</p>
            <label className="gemini-manual-import">Gemini image chunein<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void importGemini(event.target.files?.[0])} /></label>
          </div>}
          {geminiError && <p role="alert">{geminiError}</p>}
          {geminiResult && <figure className="ai-generated-result"><img src={geminiResult.imageUrl} alt="Operator-imported AI illustration, not CCTV evidence" />
            <figcaption><strong>AI GENERATED · CCTV evidence nahi</strong><p>{geminiResultSource === 'auto' ? 'Tasveer Gemini page se li gai. Side views AI ke anumaan hain.' : 'Drishti imported image ka Gemini source verify nahi kar sakta. Side views AI ke anumaan hain.'}</p>
              <a href={geminiResult.imageUrl} download="drishti-ai-import-not-evidence.png">Label wali AI tasveer download karein</a></figcaption></figure>}
        </details>
      </div>
    </section>
  );
}
