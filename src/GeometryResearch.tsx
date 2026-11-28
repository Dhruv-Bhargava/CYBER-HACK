import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Clock3, Download, FileVideo2, RotateCcw, ShieldCheck } from 'lucide-react';
import { Analysis, Candidate, formatDuration } from './api';

type Props = { analyses: Analysis[]; analysisId: string; onSelect: (id: string) => void };
type Landmark = [number, number];
type GeometryPayload = {
  sourceEvidence: { filename: string; sha256: string };
  timeAlignment: { clipOffsetSeconds: number | null; clockBasis: string };
  frames: { candidateId: string; landmarkImageSize: { width: number; height: number };
    landmarks: { name: string; status: string; point: Landmark | null }[];
    regions: { region: string; status: string; basis: string }[] }[];
};

const regions = [
  ['Forehead', 'Unavailable', 'Five-point face detector does not measure this region.'],
  ['Eyes', 'Observed points', 'Eye-center landmarks only; eyelids and visibility are not classified.'],
  ['Nose', 'Observed point', 'Detector point only; no shape or depth claim.'],
  ['Cheeks', 'Unavailable', 'No cheek landmarks or occlusion segmentation available.'],
  ['Mouth', 'Observed points', 'Mouth-corner landmarks only; covered/visible status is not inferred.'],
  ['Chin', 'Unavailable', 'No chin landmark available from this detector.'],
  ['Jawline', 'Unavailable', 'No jaw contour or calibrated geometry available.'],
] as const;

function SyntheticMesh({ wireframe, zoom, points }: { wireframe: boolean; zoom: number; points?: Landmark[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [rotation, setRotation] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; rx: number; ry: number } | null>(null);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const ctx = element.getContext('2d');
    if (!ctx) return;
    const width = element.clientWidth * devicePixelRatio;
    const height = element.clientHeight * devicePixelRatio;
    element.width = width;
    element.height = height;
    ctx.clearRect(0, 0, width, height);
    const cx = width / 2, cy = height / 2;
    const rx = Math.min(width, height) * 0.31 * zoom;
    const ry = Math.min(width, height) * 0.39 * zoom;
    const cosY = Math.cos(rotation.y), sinY = Math.sin(rotation.y);
    const cosX = Math.cos(rotation.x), sinX = Math.sin(rotation.x);
    const project = (u: number, v: number) => {
      const z = Math.sqrt(Math.max(0, 1 - u * u - v * v));
      const x = u * cosY + z * sinY;
      const zz = -u * sinY + z * cosY;
      const y = v * cosX - zz * sinX;
      return [cx + x * rx, cy + y * ry, zz] as const;
    };
    const rows = 16, cols = 20;
    const mesh: (readonly [number, number, number])[][] = [];
    for (let row = 0; row <= rows; row++) {
      const v = -0.96 + 1.92 * row / rows;
      const line = [];
      for (let col = 0; col <= cols; col++) {
        const u = -0.76 + 1.52 * col / cols;
        line.push(project(u, v));
      }
      mesh.push(line);
    }
    if (!wireframe) {
      for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
        const a = mesh[row][col], b = mesh[row][col + 1], c = mesh[row + 1][col + 1], d = mesh[row + 1][col];
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.closePath();
        ctx.fillStyle = `rgba(48, 95, 123, ${0.08 + Math.max(0, (a[2] + b[2] + c[2] + d[2]) / 4) * 0.1})`;
        ctx.fill();
      }
    }
    ctx.strokeStyle = '#70a5b0'; ctx.lineWidth = Math.max(1, devicePixelRatio);
    for (const line of mesh) {
      ctx.beginPath();
      line.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
      ctx.stroke();
    }
    for (let col = 0; col <= cols; col += 2) {
      ctx.beginPath();
      mesh.forEach((line, i) => i ? ctx.lineTo(line[col][0], line[col][1]) : ctx.moveTo(line[col][0], line[col][1]));
      ctx.stroke();
    }
    // These five points are the detector's actual crop-relative observations.
    // They are shown in 2D on the comparison crop, never projected onto this synthetic mesh.
    void points;
  }, [rotation, zoom, wireframe, points]);

  return <div className="geometry-mesh-wrap">
    <canvas ref={canvas} aria-label="Synthetic procedural reference mesh; not reconstructed from CCTV" onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, rx: rotation.x, ry: rotation.y }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (!drag.current) return; setRotation({ x: drag.current.rx + (e.clientY - drag.current.y) * .009, y: drag.current.ry + (e.clientX - drag.current.x) * .009 }); }} onPointerUp={() => { drag.current = null; }} />
    <span className="geometry-mesh-label">SYNTHETIC REFERENCE MESH</span>
  </div>;
}

export default function GeometryResearch({ analyses, analysisId, onSelect }: Props) {
  const [record, setRecord] = useState<Analysis | null>(null);
  const [geometry, setGeometry] = useState<GeometryPayload | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [selectedId, setSelectedId] = useState('');
  const [wireframe, setWireframe] = useState(true);
  const [zoom, setZoom] = useState(1);
  const video = useRef<HTMLVideoElement>(null);
  const activeId = analysisId || analyses.find((a) => a.status === 'completed')?.id || '';

  const activeStatus = analyses.find((item) => item.id === activeId)?.status;
  const processing = activeStatus === 'queued' || activeStatus === 'running';

  useEffect(() => {
    setRecord(null);
    setGeometry(null);
    setError('');
    if (!activeId || processing) return;
    let alive = true;
    void Promise.all([
      fetch(`/api/analyses/${activeId}`, { credentials: 'same-origin' }).then(async (response) => { if (!response.ok) throw new Error('Could not load the selected investigation.'); return response.json() as Promise<Analysis>; }),
      fetch(`/api/analyses/${activeId}/geometry`, { credentials: 'same-origin' }).then(async (response) => { if (!response.ok) throw new Error('Could not load source-linked geometry observations.'); return response.json() as Promise<GeometryPayload>; }),
    ]).then(([data, observations]) => { if (alive) { setRecord(data); setGeometry(observations); setSelectedId((current) => data.candidates.some((c) => c.id === current) ? current : data.candidates[0]?.id || ''); } }).catch((failure: unknown) => { if (alive) setError(failure instanceof Error ? failure.message : 'Could not load geometry observations.'); });
    return () => { alive = false; };
  }, [activeId, activeStatus, processing, retry]);

  const frames = useMemo(() => [...(record?.candidates || [])].sort((a, b) => a.time - b.time), [record]);
  const selected = frames.find((frame) => frame.id === selectedId) || frames[0];
  const eventOffset = geometry?.timeAlignment.clipOffsetSeconds ?? null;
  const selectedGeometry = geometry?.frames.find((frame) => frame.candidateId === selected?.id);
  const pointNames = ['left_eye_center', 'right_eye_center', 'nose_point', 'left_mouth_corner', 'right_mouth_corner'];
  const selectedLandmarks = pointNames.map((name) => {
    const point = selectedGeometry?.landmarks.find((item) => item.name === name);
    return point?.status === 'detector_point_observed' ? point.point : null;
  });
  const selectedRegions = selectedGeometry?.regions || [];
  const imageWidth = selectedGeometry?.landmarkImageSize.width || 1;
  const imageHeight = selectedGeometry?.landmarkImageSize.height || 1;
  const eventMarker = record?.result?.windowStart != null && record?.result?.windowEnd != null && eventOffset != null
    ? Math.min(100, Math.max(0, ((eventOffset - record.result.windowStart) / Math.max(.001, record.result.windowEnd - record.result.windowStart)) * 100)) : null;
  const noFaceSamples = record?.result?.personWithoutFaceSamples || [];
  const eyeLineDegrees = selectedLandmarks[0] && selectedLandmarks[1]
    ? Math.atan2(selectedLandmarks[1][1] - selectedLandmarks[0][1], selectedLandmarks[1][0] - selectedLandmarks[0][0]) * 180 / Math.PI
    : null;

  const seek = (frame: Candidate) => {
    setSelectedId(frame.id);
    if (video.current) { video.current.currentTime = frame.time; void video.current.play().catch(() => undefined); }
  };

  return <div className="geometry-workspace">
    <section className="panel geometry-case-select">
      <label htmlFor="geometry-analysis">Investigation record</label>
      <select id="geometry-analysis" value={activeId} onChange={(event) => onSelect(event.target.value)}>
        {!analyses.some((a) => a.id === activeId) && activeId && <option value={activeId}>{activeId}</option>}
        <option value="">Choose a completed analysis</option>
        {analyses.filter((item) => item.status === 'completed').map((item) => <option key={item.id} value={item.id}>{item.caseRef || item.clipName} · {item.transactionTime}</option>)}
      </select>
    </section>
    {error ? <section className="panel geometry-empty" role="alert"><h2>Could not load the investigation</h2><p>{error}</p><button className="button button-outline" type="button" onClick={() => { setError(''); setRetry((value) => value + 1); }}>Retry</button></section>
      : !record && activeId ? <section className="panel geometry-empty" role="status"><h2>{processing ? 'Analysis in progress' : 'Loading investigation'}</h2></section>
      : !record ? <section className="panel geometry-empty"><FileVideo2 size={24} /><h2>Choose a completed case</h2><p>This workspace shows source-linked landmarks and conservative visibility availability for that review.</p></section> : <>
      <section className="panel geometry-time-panel">
        <div className="geometry-section-heading"><div><h2>Incident time alignment</h2><p>{record.clipName} · source clip stays unchanged</p></div><span className="local-chip"><Clock3 size={14} /> CLIP OFFSET {eventOffset == null ? 'UNAVAILABLE' : formatDuration(eventOffset)}</span></div>
        {eventOffset == null && <p>{geometry?.timeAlignment.clockBasis}</p>}
        {record.timeMode === 'absolute' && eventOffset != null && <p className="geometry-time-explain">Bank event: <strong>{record.transactionTime}</strong> · CCTV clip starts: <strong>{record.clipStartTime || 'not recorded'}</strong>. The clip-relative event offset is the difference between those timestamps. Use the same clock basis/time zone for both source timestamps.</p>}
        <div className="geometry-time-rail"><span>{formatDuration(record.result.windowStart || 0)}</span><div className="geometry-rail" aria-label="Candidate frame timeline">{eventMarker != null && <i className="geometry-event-marker" style={{ left: `${eventMarker}%` }} title={`Incident at ${formatDuration(eventOffset!)}`} />}{noFaceSamples.map((seconds) => <button type="button" className="geometry-no-face" key={`miss-${seconds}`} style={{ left: `${Math.min(99, Math.max(1, ((seconds - (record.result.windowStart || 0)) / Math.max(.001, (record.result.windowEnd || 0) - (record.result.windowStart || 0))) * 100))}%` }} onClick={() => { if (video.current) video.current.currentTime = seconds; }} title={`Person sample without a saved face candidate at ${formatDuration(seconds)}`} aria-label={`Seek to sample without face candidate at ${formatDuration(seconds)}`} />)}{frames.map((frame) => <button type="button" key={frame.id} style={{ left: `${Math.min(99, Math.max(1, ((frame.time - (record.result.windowStart || 0)) / Math.max(.001, (record.result.windowEnd || 0) - (record.result.windowStart || 0))) * 100))}%` }} onClick={() => seek(frame)} title={`${frame.timeLabel}, track ${frame.trackId}`} aria-label={`Inspect extracted face frame at ${frame.timeLabel}`} />)}</div><span>{formatDuration(record.result.windowEnd || 0)}</span></div>
        <div className="geometry-time-legend"><span><i className="geometry-legend-event" />Incident time</span><span><i className="geometry-legend-candidate" />Saved face candidate</span><span><i className="geometry-legend-missed" />Person sample without face candidate</span><span>{record.result.sampledFrames || 0} samples · {frames.length} saved candidates</span></div>
        <div className="geometry-formula"><strong>Example:</strong> CCTV starts 14:00, incident is 16:00 → offset 02:00:00 (7,200 seconds). A ±15-second review window is 15:59:45–16:00:15 on that same clock.</div>
      </section>

      <div className="geometry-layout">
        <section className="panel geometry-source-panel"><div className="geometry-section-heading"><div><h2>Source clip and extracted frames</h2><p>Every thumbnail opens its original clip time; frame timestamps remain clip-relative.</p></div><a className="button button-outline button-compact" href={`/api/evidence/${record.id}/manifest.csv`} download><Download size={14} /> Clip manifest CSV</a></div>
          <video ref={video} src={`/api/clips/${record.clipId}/video`} controls muted playsInline preload="metadata" onLoadedMetadata={(event) => { if (selected) event.currentTarget.currentTime = selected.time; }} />
          {selected && <figure className="geometry-source-still"><img src={selected.frameUrl} alt={`Unmodified source video frame at clip time ${selected.timeLabel}`} /><figcaption>Unmodified source frame · clip time {selected.timeLabel} · track {selected.trackId}. The crop below is a separate detector output.</figcaption></figure>}
          {frames.length ? <div className="geometry-frame-grid">{frames.map((frame, index) => <button type="button" key={frame.id} className={`geometry-frame ${selected?.id === frame.id ? 'geometry-frame-active' : ''}`} onClick={() => seek(frame)}><img src={frame.imageUrl} alt={`Original extracted face crop ${index + 1} at ${frame.timeLabel}`} /><span><strong>{frame.timeLabel}</strong><small>Track {String(frame.trackId).padStart(2, '0')} · quality {Math.round(frame.score)}/100</small></span></button>)}</div> : <p className="geometry-empty-inline">No face candidates were saved in this analysis. Source video remains available above.</p>}
        </section>
        <section className="panel geometry-research-panel"><div className="geometry-section-heading"><div><h2>3D geometry research view</h2><p>Interactive synthetic reference surface. Not generated from a person or CCTV frame.</p></div><button className="button button-outline button-compact" type="button" onClick={() => setWireframe((value) => !value)}>{wireframe ? 'Solid mesh' : 'Wireframe'}</button></div>
          <SyntheticMesh wireframe={wireframe} zoom={zoom} />
          <label className="geometry-zoom">Zoom <input type="range" min="0.65" max="1.5" step="0.05" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} /><span>{Math.round(zoom * 100)}%</span><button className="text-button" type="button" onClick={() => setZoom(1)}><RotateCcw size={13} /> Reset</button></label>
          <div className="geometry-provenance"><AlertTriangle size={16} /><p>Rotation is a UI interaction with a procedural mesh only. It does not reconstruct hidden facial geometry. No mesh is saved as case evidence.</p></div>
          {selected && <div className="geometry-observed"><h3>Observed detector points · {selected.timeLabel}</h3><div className="geometry-landmark-compare"><div className="geometry-landmark-image"><img src={selected.imageUrl} alt="Original face crop" />{selectedLandmarks.some(Boolean) && <svg viewBox={`0 0 ${imageWidth} ${imageHeight}`} preserveAspectRatio="none" aria-label="Measured detector point locations">{selectedLandmarks.map((point, index) => point && <g key={pointNames[index]}><circle cx={point[0]} cy={point[1]} r={imageWidth * .018} /><text x={point[0] + imageWidth * .025} y={point[1]}>{index + 1}</text></g>)}</svg>}</div><div className="geometry-point-list">{['Left eye centre', 'Right eye centre', 'Nose point', 'Left mouth corner', 'Right mouth corner'].map((name, index) => <span key={name}><i />{name}: {selectedLandmarks[index] ? 'measured in crop' : 'unavailable'}</span>)}</div></div><div className="geometry-signal-line"><span>Sharpness / blur proxy: {selected.metrics.sharpness}/100</span><span>Illumination: {selected.metrics.illumination}/100</span><span>Eye-line angle: {eyeLineDegrees == null ? 'unavailable' : `${eyeLineDegrees.toFixed(1)}° in image plane`}</span><span>Yaw / pitch / depth: unavailable</span></div><small>These are five existing detector landmarks, not MediaPipe’s 478-point Face Landmarker output. The eye-line angle is an uncalibrated 2D image measurement.</small></div>}
        </section>
      </div>
      <section className="panel geometry-visibility-panel"><div className="geometry-section-heading"><div><h2>Facial region observability</h2><p>Region-level occlusion labels require a validated segmentation model; the current five-point detector does not supply that evidence.</p></div><span className="local-chip"><ShieldCheck size={14} /> SOURCE LINKED</span></div>
        <div className="geometry-region-list">{regions.map(([name, fallbackStatus, fallbackExplanation]) => {
          const item = selectedRegions.find((entry) => entry.region === name.toLowerCase());
          const pointObserved = (index: number) => Boolean(selectedLandmarks[index]);
          const localStatus = name === 'Eyes' && pointObserved(0) && pointObserved(1) ? 'points_observed'
            : name === 'Nose' && pointObserved(2) ? 'point_observed'
              : name === 'Mouth' && pointObserved(3) && pointObserved(4) ? 'points_observed'
                : name === 'Eyes' || name === 'Nose' || name === 'Mouth' ? 'unavailable' : fallbackStatus.toLowerCase().replace(/ /g, '_');
          const status = item?.status || (selected ? localStatus : 'unavailable');
          const explanation = item?.basis || (selected ? fallbackExplanation : 'Select a saved frame to inspect its available detector observations.');
          const observed = status.includes('observed');
          return <div className="geometry-region" key={name}><strong>{name}</strong><span className={observed ? 'geometry-status-observed' : 'geometry-status-unavailable'}>{status.replace(/_/g, ' ')}</span><p>{explanation}</p></div>;
        })}</div>
        <div className="geometry-limit-note">No “mask”, “cap”, or “helmet” classification is made here. A covered or missed facial point is recorded as unavailable for examination, not as an identity cue. Relative ratios, absolute dimensions, depth and calibrated head pose remain unavailable without a validated model and camera calibration.{geometry?.sourceEvidence.sha256 ? <span className="geometry-hash">Source SHA-256 · {geometry.sourceEvidence.sha256}</span> : null}</div>
      </section>
    </>}
  </div>;
}
