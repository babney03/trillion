"use client";

// Adding photos to a record, and showing them in the records and the pack.

import { useEffect, useRef, useState } from "react";
import type { PhotoRef } from "@/lib/store";
import { shrink, putPhoto, photoId, photoUrl, deletePhotoLocal } from "@/lib/photos";

const MAX_PHOTOS = 6;

export function PhotoPicker({ photos, onChange }: { photos: PhotoRef[]; onChange: (p: PhotoRef[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setErr("");
    const added: PhotoRef[] = [];
    try {
      for (const f of Array.from(files).slice(0, MAX_PHOTOS - photos.length)) {
        if (!f.type.startsWith("image/")) continue;
        const { blob, w, h } = await shrink(f);
        const id = photoId();
        await putPhoto({ id, blob, uploaded: false });
        added.push({ id, caption: "", w, h });
      }
    } catch {
      setErr("That photo couldn't be added. Try taking it again, or choose a different one.");
    } finally {
      if (added.length) onChange([...photos, ...added]);
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  const remove = (id: string) => {
    deletePhotoLocal(id).catch(() => {});
    onChange(photos.filter((p) => p.id !== id));
  };

  return (
    <div className="photos">
      <div className="photos__head">
        <span className="photos__label">Photos</span>
        <span className="muted small">Optional. A defect, a label, a repair, the scene of an incident.</span>
      </div>
      {photos.length > 0 && (
        <ul className="photos__grid">
          {photos.map((p, i) => (
            <li key={p.id} className="photos__item">
              <Thumb photo={p} />
              <input
                type="text"
                aria-label={`Caption for photo ${i + 1}`}
                placeholder="What it shows"
                value={p.caption}
                onChange={(e) => onChange(photos.map((x) => (x.id === p.id ? { ...x, caption: e.target.value.slice(0, 140) } : x)))}
              />
              <button type="button" className="btn btn--quiet btn--small" onClick={() => remove(p.id)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {photos.length < MAX_PHOTOS && (
        <label className={`btn btn--small photos__add${busy ? " is-busy" : ""}`}>
          <input ref={input} type="file" accept="image/*" multiple className="sr" disabled={busy} onChange={(e) => add(e.target.files)} />
          {busy ? "Adding…" : photos.length ? "Add another photo" : "Take or add a photo"}
        </label>
      )}
      {err && (
        <p className="acct__error" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}

function usePhotoUrl(id: string) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    photoUrl(id).then((u) => {
      made = u;
      if (live) setUrl(u);
      else if (u) URL.revokeObjectURL(u);
    });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id]);
  return url;
}

export function Thumb({ photo, onOpen }: { photo: PhotoRef; onOpen?: () => void }) {
  const url = usePhotoUrl(photo.id);
  const ratio = `${photo.w} / ${photo.h}`;
  if (url === undefined) return <span className="thumb thumb--loading" style={{ aspectRatio: ratio }} aria-hidden="true" />;
  if (url === null)
    return (
      <span className="thumb thumb--missing" style={{ aspectRatio: ratio }}>
        Photo not on this device
      </span>
    );
  const img = <img className="thumb" src={url} alt={photo.caption || "Record photo"} width={photo.w} height={photo.h} style={{ aspectRatio: ratio }} />;
  return onOpen ? (
    <button type="button" className="thumb__btn" onClick={onOpen} aria-label={`Open photo${photo.caption ? `: ${photo.caption}` : ""}`}>
      {img}
    </button>
  ) : (
    img
  );
}

// Photos on a saved record, with a full-screen view on tap.
export function PhotoStrip({ photos }: { photos: PhotoRef[] }) {
  const [open, setOpen] = useState<PhotoRef | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  return (
    <>
      <ul className="photostrip">
        {photos.map((p) => (
          <li key={p.id}>
            <figure>
              <Thumb photo={p} onOpen={() => setOpen(p)} />
              {p.caption && <figcaption>{p.caption}</figcaption>}
            </figure>
          </li>
        ))}
      </ul>
      {open && (
        <dialog ref={dialog} className="lightbox" onClose={() => setOpen(null)} onClick={(e) => e.target === dialog.current && dialog.current?.close()}>
          <figure>
            <Thumb photo={open} />
            {open.caption && <figcaption>{open.caption}</figcaption>}
          </figure>
          <form method="dialog">
            <button className="btn btn--ink btn--small">Close</button>
          </form>
        </dialog>
      )}
    </>
  );
}
