"use client";
// Shift report attachments (084): up to 5 photos or PDFs on a report, for when the night needs a
// picture (the dripping AC) or a file (the repair quote). Optional: most nights nobody touches it.
// Files live in the private "report-files" bucket at <restaurant id>/<report id>/<file>; the folder
// is the list. Only people who can read shift reports can see them.
import { useEffect, useRef, useState } from "react";
import { FileText, Paperclip, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { shrinkPhoto } from "./photos";

const BUCKET = "report-files";
export const MAX_FILES = 5;
const MAX_BYTES = 10 * 1024 * 1024;
const PDF = "application/pdf";

export type StoredFile = {path: string; name: string; pdf: boolean};
// What the form holds until the report is saved: files already on the report, ones to add, ones to take out.
export type FileChanges = {kept: StoredFile[]; added: File[]};
export const noFiles = (): FileChanges => ({kept: [], added: []});

// "1734370000000-AC quote.pdf" is shown as "AC quote.pdf".
const shownName = (path: string) => (path.split("/").pop() ?? "").replace(/^\d+-/, "");
const safeName = (name: string) => name.replace(/[^\w.() -]+/g, "-").replace(/^[-. ]+/, "").slice(-80) || "file";
const isPdf = (name: string, type = "") => type === PDF || /\.pdf$/i.test(name);

export async function listReportFiles(restaurantId: string, reportId: string): Promise<StoredFile[]> {
  if (!supabase) return [];
  const {data, error} = await supabase.storage.from(BUCKET).list(`${restaurantId}/${reportId}`, {limit: 20, sortBy: {column: "name", order: "asc"}});
  if (error || !data) return [];
  return data.filter(item => item.id).map(item => {
    const path = `${restaurantId}/${reportId}/${item.name}`;
    return {path, name: shownName(path), pdf: isPdf(item.name)};
  });
}

// Uploads what was added and removes what was taken out. Returns how many files didn't make it.
export async function saveReportFiles(restaurantId: string, reportId: string, before: StoredFile[], changes: FileChanges): Promise<number> {
  if (!supabase) return changes.added.length;
  let failed = 0;
  const gone = before.filter(file => !changes.kept.some(kept => kept.path === file.path)).map(file => file.path);
  if (gone.length) await supabase.storage.from(BUCKET).remove(gone);
  for (const original of changes.added) {
    const file = original.type.startsWith("image/") ? await shrinkPhoto(original) : original;
    const path = `${restaurantId}/${reportId}/${Date.now()}-${safeName(file.name)}`;
    const {error} = await supabase.storage.from(BUCKET).upload(path, file, {contentType: file.type || (isPdf(file.name) ? PDF : "image/jpeg")});
    if (error) failed++;
  }
  return failed;
}

// Before a report is deleted, its files go too (they are kept only as long as the report).
export async function removeReportFiles(restaurantId: string, reportId: string) {
  const files = await listReportFiles(restaurantId, reportId);
  if (files.length && supabase) await supabase.storage.from(BUCKET).remove(files.map(file => file.path));
}

async function signed(paths: string[]): Promise<Record<string, string>> {
  if (!supabase || !paths.length) return {};
  const {data} = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
  return Object.fromEntries((data ?? []).filter(link => link.path && link.signedUrl).map(link => [link.path as string, link.signedUrl as string]));
}

// The "Attachments" box at the end of the report form.
export function AttachFiles({value, onChange}: {value: FileChanges; onChange: (next: FileChanges) => void}) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");
  const [links, setLinks] = useState<Record<string, string>>({});
  // Little previews of photos picked on this phone, and links for photos already on the report.
  const previews = useObjectUrls(value.added);
  useEffect(() => {
    let live = true;
    void signed(value.kept.filter(file => !file.pdf).map(file => file.path)).then(found => { if (live) setLinks(found); });
    return () => { live = false; };
  }, [value.kept]);
  const count = value.kept.length + value.added.length;
  function pick(list: FileList | null) {
    setProblem("");
    const picked = [...(list ?? [])];
    const ok = picked.filter(file => (file.type.startsWith("image/") || isPdf(file.name, file.type)) && file.size <= MAX_BYTES);
    const room = Math.max(0, MAX_FILES - count);
    if (ok.length < picked.length) setProblem("Only photos and PDFs up to 10 MB can be attached.");
    else if (ok.length > room) setProblem(`A report can have up to ${MAX_FILES} attachments.`);
    if (ok.length && room) onChange({...value, added: [...value.added, ...ok.slice(0, room)]});
    if (input.current) input.current.value = "";
  }
  const photos = [
    ...value.kept.filter(file => !file.pdf).map(file => ({key: file.path, src: links[file.path], name: file.name, drop: () => onChange({...value, kept: value.kept.filter(k => k !== file)})})),
    ...value.added.map((file, i) => ({file, i})).filter(({file}) => !isPdf(file.name, file.type)).map(({file, i}) => ({key: `new-${i}`, src: previews[i], name: file.name, drop: () => onChange({...value, added: value.added.filter((_, j) => j !== i)})})),
  ];
  const pdfs = [
    ...value.kept.filter(file => file.pdf).map(file => ({key: file.path, name: file.name, size: "", drop: () => onChange({...value, kept: value.kept.filter(k => k !== file)})})),
    ...value.added.map((file, i) => ({file, i})).filter(({file}) => isPdf(file.name, file.type)).map(({file, i}) => ({key: `new-${i}`, name: file.name, size: kb(file.size), drop: () => onChange({...value, added: value.added.filter((_, j) => j !== i)})})),
  ];
  return <div className="panel dash-panel rf-box">
    <p className="rf-title">{count ? `Attachments · ${count}` : "Attachments"}</p>
    {photos.length > 0 && <div className="rf-thumbs">{photos.map(photo => <span key={photo.key} className="rf-thumb">
      {photo.src ? <img src={photo.src} alt={photo.name} /> : <span className="rf-thumb-wait" aria-hidden="true" />}
      <button type="button" className="rf-x" aria-label={`Take out ${photo.name}`} onClick={photo.drop}><X size={14} /></button>
    </span>)}</div>}
    {pdfs.map(file => <div key={file.key} className="rf-file">
      <span className="rf-file-ic" aria-hidden="true">PDF</span>
      <span className="rf-file-name"><span data-no-translate>{file.name}</span>{file.size && <small>{file.size}</small>}</span>
      <button type="button" className="rf-file-x" aria-label={`Take out ${file.name}`} onClick={file.drop}><X size={16} /></button>
    </div>)}
    {count < MAX_FILES && <div><button type="button" className="btn secondary" onClick={() => input.current?.click()}><Paperclip size={14} aria-hidden="true" />{count ? "Attach another" : "Attach a photo or file"}</button></div>}
    <input ref={input} type="file" accept="image/*,application/pdf" multiple hidden onChange={e => pick(e.target.files)} />
    <p className="rf-hint">{count ? `Up to ${MAX_FILES}. Only managers who read reports see them.` : "Optional. A photo of what happened or a file like a quote."}</p>
    {problem && <p className="rf-problem" role="alert">{problem}</p>}
  </div>;
}

// The "Attachments" section of a past report: photos open full size, PDFs open in a new tab.
export function ReportAttachments({restaurantId, reportId, refresh}: {restaurantId: string; reportId: string; refresh?: string | null}) {
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [viewing, setViewing] = useState<StoredFile | null>(null);
  useEffect(() => {
    let live = true;
    void listReportFiles(restaurantId, reportId).then(async found => {
      const urls = await signed(found.map(file => file.path));
      if (live) { setFiles(found); setLinks(urls); }
    });
    return () => { live = false; };
  }, [restaurantId, reportId, refresh]);
  if (!files.length) return null;
  const photos = files.filter(file => !file.pdf), pdfs = files.filter(file => file.pdf);
  return <div>
    <p className="eyebrow muted">{`Attachments · ${files.length}`}</p>
    {photos.length > 0 && <div className="rf-thumbs">{photos.map(file => <button key={file.path} type="button" className="rf-thumb" aria-label={`Open ${file.name}`} onClick={() => setViewing(file)}>
      {links[file.path] ? <img src={links[file.path]} alt={file.name} /> : <span className="rf-thumb-wait" aria-hidden="true" />}
    </button>)}</div>}
    {pdfs.map(file => <a key={file.path} className="rf-file rf-file-open" href={links[file.path]} target="_blank" rel="noreferrer">
      <span className="rf-file-ic" aria-hidden="true"><FileText size={16} /></span>
      <span className="rf-file-name"><span data-no-translate>{file.name}</span><small>Tap to open</small></span>
      <span />
    </a>)}
    {viewing && links[viewing.path] && <div className="tc-viewer" role="dialog" aria-modal="true" aria-label="Photo" onClick={() => setViewing(null)}>
      <button type="button" className="tc-viewer-close" aria-label="Close the photo" autoFocus onClick={() => setViewing(null)}><X size={20} /></button>
      <img src={links[viewing.path]} alt={viewing.name} onClick={e => e.stopPropagation()} />
    </div>}
  </div>;
}

const kb = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function useObjectUrls(files: File[]) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const made = files.map(file => file.type.startsWith("image/") ? URL.createObjectURL(file) : "");
    setUrls(made);
    return () => made.forEach(url => url && URL.revokeObjectURL(url));
  }, [files]);
  return urls;
}
