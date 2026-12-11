import { AnimatePresence, motion, Reorder, useDragControls } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Category, type Settings } from "../lib/api";
import { COLOR_NAMES, MASCOT_IDS, SHAPE_NAMES, lookFor } from "../lib/mascots";
import { folderNameProblem, parseExtensions, sharedWith, usedFolderNames } from "../lib/rules";
import { Blob } from "../components/Blob";
import { Button, Sheet, Toggle, bouncy } from "../components/ui";

interface Props {
  settings: Settings;
  onSettings: (s: Settings) => void;
  toast: (msg: string) => void;
}

type Editing =
  | { kind: "category"; draft: Category; isNew: boolean }
  | { kind: "special"; which: "__other" | "__existing"; folderName: string }
  | null;

export function CategoriesScreen({ settings, onSettings, toast }: Props) {
  const rules = settings.rules;
  const [cats, setCats] = useState<Category[]>(rules.categories);
  const [editing, setEditing] = useState<Editing>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const catsRef = useRef(cats);
  catsRef.current = cats;

  // Follow outside changes (reset, saves).
  useEffect(() => setCats(rules.categories), [rules.categories]);

  const saveCats = (next: Category[]) => {
    setCats(next);
    onSettings({ ...settings, rules: { ...rules, categories: next } });
  };

  const addNew = () => {
    const usedShapes = new Set(cats.map((c) => c.mascot));
    const mascot = MASCOT_IDS.find((m) => !usedShapes.has(m)) ?? MASCOT_IDS[cats.length % MASCOT_IDS.length];
    let name = "New category";
    for (let i = 2; usedFolderNames(rules).has(name.toLowerCase()); i++) name = `New category ${i}`;
    setEditing({
      kind: "category",
      isNew: true,
      draft: { id: `custom-${Date.now()}`, name, folderName: name, extensions: [], mascot, color: "", enabled: true },
    });
  };

  const reset = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      window.setTimeout(() => setConfirmReset(false), 3500);
      return;
    }
    setConfirmReset(false);
    const d = await api.defaultRules();
    onSettings({
      ...settings,
      rules: { ...rules, categories: d.categories, otherFolderName: d.otherFolderName, existingFoldersName: d.existingFoldersName },
    });
    toast("Categories are back to the defaults. Folders you already sorted stay as they are.");
  };

  const enabledCount = cats.filter((c) => c.enabled).length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Categories</h1>
          <p className="page-sub">
            {enabledCount} of {cats.length} on. Drag to change the order: if two categories share a file type, the higher one wins.
          </p>
        </div>
        <div className="page-actions">
          <Button variant={confirmReset ? "secondary" : "ghost"} onClick={reset}>
            {confirmReset ? "Tap again to reset" : "Reset to defaults"}
          </Button>
          <Button onClick={addNew} icon={<span className="plus">+</span>}>
            New category
          </Button>
        </div>
      </div>

      <Reorder.Group axis="y" values={cats} onReorder={setCats} className="cat-list" as="div">
        {cats.map((c, i) => (
          <CategoryRow
            key={c.id}
            cat={c}
            index={i}
            all={cats}
            onOpen={() => setEditing({ kind: "category", draft: { ...c, extensions: [...c.extensions] }, isNew: false })}
            onToggle={(enabled) => saveCats(cats.map((x) => (x.id === c.id ? { ...x, enabled } : x)))}
            onDragEnd={() => saveCats(catsRef.current)}
          />
        ))}
      </Reorder.Group>

      <div className="section-head">
        <h2>Special folders</h2>
        <span className="section-note">Rename the folders Sorty uses for everything else.</span>
      </div>
      <div className="cat-list">
        <SpecialRow
          mascot="cloud"
          title={rules.otherFolderName}
          hint={rules.unknownMode === "moveToOther" ? "Files with no category" : "Not used: files with no category stay put (see Settings)"}
          onOpen={() => setEditing({ kind: "special", which: "__other", folderName: rules.otherFolderName })}
        />
        <SpecialRow
          mascot="nest"
          title={rules.existingFoldersName}
          hint={rules.subfolderMode === "moveToExisting" ? "Folders that were already inside" : "Not used right now (see Settings)"}
          onOpen={() => setEditing({ kind: "special", which: "__existing", folderName: rules.existingFoldersName })}
        />
      </div>

      <CategoryEditor
        editing={editing?.kind === "category" ? editing : null}
        settings={settings}
        onClose={() => setEditing(null)}
        onSave={(draft, isNew) => {
          const clean = { ...draft, name: draft.name.trim(), folderName: draft.folderName.trim() };
          saveCats(isNew ? [...cats, clean] : cats.map((c) => (c.id === clean.id ? clean : c)));
          setEditing(null);
        }}
        onDelete={(id) => {
          saveCats(cats.filter((c) => c.id !== id));
          setEditing(null);
          toast("Category deleted. Its folder and files stay where they are.");
        }}
      />

      <SpecialEditor
        editing={editing?.kind === "special" ? editing : null}
        settings={settings}
        onClose={() => setEditing(null)}
        onSave={(which, folderName) => {
          onSettings({
            ...settings,
            rules: which === "__other" ? { ...rules, otherFolderName: folderName.trim() } : { ...rules, existingFoldersName: folderName.trim() },
          });
          setEditing(null);
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------

function CategoryRow({
  cat,
  index,
  all,
  onOpen,
  onToggle,
  onDragEnd,
}: {
  cat: Category;
  index: number;
  all: Category[];
  onOpen: () => void;
  onToggle: (v: boolean) => void;
  onDragEnd: () => void;
}) {
  const controls = useDragControls();
  const [pulse, setPulse] = useState(0);
  const shown = cat.extensions.slice(0, 6);
  const more = cat.extensions.length - shown.length;
  const shared = cat.enabled ? sharedWith(cat, all) : new Map();

  return (
    <Reorder.Item
      value={cat}
      as="div"
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDragEnd}
      className={`cat-row card ${cat.enabled ? "" : "is-off"}`}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...bouncy, delay: index * 0.03 }}
      whileDrag={{ scale: 1.02, boxShadow: "0 24px 50px -20px rgba(20,10,40,0.45)", zIndex: 5 }}
    >
      <div
        className="drag-handle"
        onPointerDown={(e) => controls.start(e)}
        title="Drag to reorder"
        aria-label={`Drag ${cat.name} to reorder`}
      >
        <svg width="12" height="20" viewBox="0 0 12 20">
          {[3, 10, 17].map((y) => (
            <g key={y}>
              <circle cx="3" cy={y} r="1.7" fill="currentColor" />
              <circle cx="9" cy={y} r="1.7" fill="currentColor" />
            </g>
          ))}
        </svg>
      </div>

      <button className="cat-main" onClick={onOpen} onMouseEnter={() => setPulse((p) => p + 1)}>
        <Blob mascot={cat.mascot} color={cat.color} size={56} mood={cat.enabled ? "idle" : "sleep"} pulse={pulse} watch={false} />
        <span className="cat-text">
          <span className="cat-name">
            {cat.name}
            {cat.folderName !== cat.name && <span className="cat-folder">folder: {cat.folderName}</span>}
          </span>
          <span className="cat-exts">
            {cat.extensions.length === 0 ? (
              <span className="cat-empty">No file types yet</span>
            ) : (
              <>
                {shown.map((e) => (
                  <span key={e} className={`ext-mini ${shared.has(e) ? "is-shared" : ""}`} title={shared.has(e) ? `Also in ${shared.get(e)}` : undefined}>
                    .{e}
                  </span>
                ))}
                {more > 0 && <span className="ext-more">+{more}</span>}
              </>
            )}
          </span>
        </span>
        <span className="cat-edit">Edit</span>
      </button>

      <Toggle label={`${cat.name} on or off`} checked={cat.enabled} onChange={onToggle} />
    </Reorder.Item>
  );
}

function SpecialRow({ mascot, title, hint, onOpen }: { mascot: string; title: string; hint: string; onOpen: () => void }) {
  return (
    <div className="cat-row card">
      <div className="drag-handle is-blank" />
      <button className="cat-main" onClick={onOpen}>
        <Blob mascot={mascot} size={56} watch={false} />
        <span className="cat-text">
          <span className="cat-name">{title}</span>
          <span className="cat-exts">
            <span className="cat-empty">{hint}</span>
          </span>
        </span>
        <span className="cat-edit">Rename</span>
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------

function CategoryEditor({
  editing,
  settings,
  onClose,
  onSave,
  onDelete,
}: {
  editing: { draft: Category; isNew: boolean } | null;
  settings: Settings;
  onClose: () => void;
  onSave: (c: Category, isNew: boolean) => void;
  onDelete: (id: string) => void;
}) {
  const [draft, setDraft] = useState<Category | null>(null);
  const [linked, setLinked] = useState(true);
  const [extText, setExtText] = useState("");
  const [badExt, setBadExt] = useState<string[]>([]);
  const [pulse, setPulse] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!editing) return;
    setDraft(editing.draft);
    setLinked(editing.draft.folderName === editing.draft.name);
    setExtText("");
    setBadExt([]);
    setConfirmDelete(false);
    setTried(false);
  }, [editing]);

  const rules = settings.rules;
  const used = useMemo(() => usedFolderNames(rules, draft?.id), [rules, draft?.id]);
  if (!draft) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;

  const set = (patch: Partial<Category>) => setDraft({ ...draft, ...patch });
  const nameError = draft.name.trim() ? null : "Give it a name.";
  const folderError =
    folderNameProblem(draft.folderName) ??
    (used.has(draft.folderName.trim().toLowerCase()) ? `"${used.get(draft.folderName.trim().toLowerCase())}" already uses this folder name.` : null);
  const others = rules.categories.filter((c) => c.id !== draft.id && c.enabled);
  // Which category really gets each shared file type: the first enabled one in list order.
  const ordered = editing?.isNew ? [...rules.categories, draft] : rules.categories.map((c) => (c.id === draft.id ? draft : c));
  const lost = draft.enabled
    ? draft.extensions.filter((e) => ordered.find((c) => c.enabled && c.extensions.includes(e))?.id !== draft.id)
    : [];
  const won = draft.extensions.filter((e) => !lost.includes(e) && others.some((c) => c.extensions.includes(e)));
  const winnerOf = (e: string) => ordered.find((c) => c.enabled && c.extensions.includes(e))?.name ?? "";

  const addExts = (text: string) => {
    const { ok, bad } = parseExtensions(text);
    if (ok.length) {
      set({ extensions: [...draft.extensions, ...ok.filter((e) => !draft.extensions.includes(e))] });
      setPulse((p) => p + 1);
    }
    setBadExt(bad);
    setExtText(bad.join(" "));
  };

  const save = () => {
    setTried(true);
    // Anything still typed in the box counts too.
    const pending = parseExtensions(extText);
    const final = { ...draft, extensions: [...draft.extensions, ...pending.ok.filter((e) => !draft.extensions.includes(e))] };
    if (nameError || folderError || pending.bad.length) {
      if (pending.bad.length) setBadExt(pending.bad);
      return;
    }
    onSave(final, editing!.isNew);
  };

  return (
    <Sheet open={!!editing} onClose={onClose} width={660}>
      <div className="editor">
        <div className="editor-hero">
          <Blob mascot={draft.mascot} color={draft.color} size={110} pulse={pulse} mood={draft.enabled ? "happy" : "sleep"} />
          <div>
            <h2 className="sheet-title">{editing?.isNew ? "New category" : draft.name || "Category"}</h2>
            <p className="sheet-sub">
              Files go into <b>{draft.folderName.trim() || "…"}</b> inside the folder you clean.
            </p>
          </div>
        </div>

        <div className="editor-scroll">
          <div className="field-row">
            <label className="field">
              <span className="field-label">Name</span>
              <input
                className={`input ${tried && nameError ? "has-error" : ""}`}
                value={draft.name}
                autoFocus={editing?.isNew}
                maxLength={40}
                onChange={(e) => set(linked ? { name: e.target.value, folderName: e.target.value } : { name: e.target.value })}
              />
              {tried && nameError && <span className="field-error">{nameError}</span>}
            </label>
            <label className="field">
              <span className="field-label">
                Folder name
                <button type="button" className={`link-chip ${linked ? "on" : ""}`} onClick={() => setLinked(!linked)}>
                  {linked ? "Same as name" : "Custom"}
                </button>
              </span>
              <input
                className={`input ${folderError ? "has-error" : ""}`}
                value={draft.folderName}
                maxLength={120}
                onChange={(e) => {
                  setLinked(false);
                  set({ folderName: e.target.value });
                }}
              />
              {folderError && <span className="field-error">{folderError}</span>}
            </label>
          </div>

          <div className="field">
            <span className="field-label">Shape</span>
            <div className="picker">
              {MASCOT_IDS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`pick ${draft.mascot === m ? "on" : ""}`}
                  title={SHAPE_NAMES[m]}
                  onClick={() => {
                    set({ mascot: m });
                    setPulse((p) => p + 1);
                  }}
                >
                  <Blob mascot={m} color={draft.color || draft.mascot} size={40} watch={false} />
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">Color</span>
            <div className="picker">
              {MASCOT_IDS.map((m) => {
                const look = lookFor(m);
                const active = (draft.color || draft.mascot) === m;
                return (
                  <button
                    key={m}
                    type="button"
                    className={`swatch ${active ? "on" : ""}`}
                    title={COLOR_NAMES[m]}
                    style={{ background: `linear-gradient(135deg, ${look.from}, ${look.to})` }}
                    onClick={() => {
                      set({ color: m === draft.mascot ? "" : m });
                      setPulse((p) => p + 1);
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div className="field">
            <span className="field-label">File types</span>
            <div className="chip-input" onClick={(e) => (e.currentTarget.querySelector("input") as HTMLInputElement)?.focus()}>
              <AnimatePresence initial={false}>
                {draft.extensions.map((e) => {
                  const sharedName = others.find((c) => c.extensions.includes(e))?.name;
                  return (
                    <motion.span
                      key={e}
                      layout
                      className={`ext-chip ${sharedName ? "is-shared" : ""}`}
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.5, opacity: 0 }}
                      transition={bouncy}
                      title={sharedName ? `Also in ${sharedName}` : undefined}
                    >
                      .{e}
                      <button type="button" aria-label={`Remove .${e}`} onClick={() => set({ extensions: draft.extensions.filter((x) => x !== e) })}>
                        ×
                      </button>
                    </motion.span>
                  );
                })}
              </AnimatePresence>
              <input
                className="chip-text"
                value={extText}
                placeholder={draft.extensions.length ? "Add more…" : "Type like .jpg, png, heic and press Enter"}
                onChange={(e) => {
                  const v = e.target.value;
                  if (/[\s,;]$/.test(v)) addExts(v);
                  else setExtText(v);
                }}
                onPaste={(e) => {
                  e.preventDefault();
                  addExts(extText + " " + e.clipboardData.getData("text"));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addExts(extText);
                  } else if (e.key === "Backspace" && !extText && draft.extensions.length) {
                    set({ extensions: draft.extensions.slice(0, -1) });
                  }
                }}
              />
            </div>
            {badExt.length > 0 && <span className="field-error">Can't use {badExt.join(", ")}. Use letters and numbers, like .jpg</span>}
            {lost.length > 0 && (
              <span className="field-hint">
                {lost.map((e) => `.${e} goes to ${winnerOf(e)}`).join(", ")}, because {lost.length === 1 ? "it's" : "they're"} higher in the list. Drag this category above to change that.
              </span>
            )}
            {won.length > 0 && (
              <span className="field-hint">
                {won.map((e) => `.${e}`).join(", ")} will come here, because this category is higher than the others that have {won.length === 1 ? "it" : "them"}.
              </span>
            )}
          </div>
        </div>

        <div className="sheet-footer editor-footer">
          {!editing?.isNew && (
            <Button
              variant={confirmDelete ? "danger" : "ghost"}
              className="footer-left"
              onClick={() => (confirmDelete ? onDelete(draft.id) : setConfirmDelete(true))}
            >
              {confirmDelete ? "Tap again to delete" : "Delete"}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>{editing?.isNew ? "Add category" : "Save"}</Button>
        </div>
      </div>
    </Sheet>
  );
}

function SpecialEditor({
  editing,
  settings,
  onClose,
  onSave,
}: {
  editing: { which: "__other" | "__existing"; folderName: string } | null;
  settings: Settings;
  onClose: () => void;
  onSave: (which: "__other" | "__existing", name: string) => void;
}) {
  const [value, setValue] = useState("");
  useEffect(() => {
    if (editing) setValue(editing.folderName);
  }, [editing]);
  const used = usedFolderNames(settings.rules, editing?.which);
  const error = folderNameProblem(value) ?? (used.has(value.trim().toLowerCase()) ? `"${used.get(value.trim().toLowerCase())}" already uses this folder name.` : null);
  const isOther = editing?.which === "__other";
  return (
    <Sheet open={!!editing} onClose={onClose} width={480}>
      <div className="editor-hero">
        <Blob mascot={isOther ? "cloud" : "nest"} size={90} watch={false} />
        <div>
          <h2 className="sheet-title">Rename folder</h2>
          <p className="sheet-sub">{isOther ? "Where files with no category go." : "Where folders that were already inside go."}</p>
        </div>
      </div>
      <label className="field">
        <span className="field-label">Folder name</span>
        <input className={`input ${error ? "has-error" : ""}`} value={value} autoFocus maxLength={120} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !error && editing && onSave(editing.which, value)} />
        {error && <span className="field-error">{error}</span>}
      </label>
      <div className="sheet-footer">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!!error} onClick={() => editing && onSave(editing.which, value)}>
          Save
        </Button>
      </div>
    </Sheet>
  );
}
