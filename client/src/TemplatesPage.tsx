import { useRef, useState, type FormEvent, type MouseEvent } from "react";
import {
  TEMPLATE_CHARACTERS_MAX,
  TEMPLATE_LINES_MAX,
  TEMPLATE_NAME_MAX_LENGTH,
  TEMPLATES_MAX,
  sortedTemplates,
  templateLineCount,
  tidyTemplateBody,
  validateTemplate,
  type Template,
} from "@nwsnotes/shared";
import { ApiError, api } from "./api";
import { ConfirmDialog } from "./ConfirmDialog";
import { pathFor, type Page } from "./route";
import { useAskBeforeNavigating } from "./unsavedWork";
import "./TemplatesPage.css";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** The Manage Templates page (see Specs/templates.md): the notebook's templates, in alphabetical order. */
export function TemplatesPage({ templates, onNavigate }: { templates: Template[]; onNavigate: (page: Page) => void }) {
  function go(event: MouseEvent, page: Page) {
    event.preventDefault();
    onNavigate(page);
  }
  const full = templates.length >= TEMPLATES_MAX;
  const newPage: Page = { name: "template", id: "new" };

  return (
    <main className="settings-page templates-page">
      <h1>Manage Templates</h1>
      <p>A template is text you can insert into the details of any long note. Click a template to change or delete it.</p>
      {full ? (
        <>
          <button type="button" className="button" disabled>
            New template
          </button>
          <p className="hint">You can have up to {TEMPLATES_MAX} templates.</p>
        </>
      ) : (
        <a className="button" href={pathFor(newPage)} onClick={(event) => go(event, newPage)}>
          New template
        </a>
      )}
      {templates.length === 0 ? (
        <p className="templates-empty">No templates yet.</p>
      ) : (
        <ul className="category-list templates-list">
          {sortedTemplates(templates).map((template) => {
            const page: Page = { name: "template", id: template.id };
            return (
              <li key={template.id}>
                <a href={pathFor(page)} onClick={(event) => go(event, page)}>
                  <span className="category-name">{template.name}</span>
                  <span className="category-tags">{plural(templateLineCount(template.body), "line")}</span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}

interface EditProps {
  /** "new" to add a template. */
  id: number | "new";
  templates: Template[];
  onSaved: (template: Template) => void;
  onDeleted: (id: number) => void;
  /** Returns to the Manage Templates page (after saving, deleting or cancelling). */
  onClose: () => void;
  onSessionExpired: () => void;
}

/** Adding and editing a template share this page. */
export function TemplateEditPage(props: EditProps) {
  const existing = props.id === "new" ? undefined : props.templates.find((template) => template.id === props.id);
  if (props.id !== "new" && !existing) {
    return (
      <main className="settings-page">
        <h1>Template not found</h1>
        <p>There is no template with id {props.id}. It may have been deleted.</p>
        <button type="button" className="button" onClick={props.onClose}>
          Back to templates
        </button>
      </main>
    );
  }
  // Keyed so that switching between templates starts a fresh form.
  return <TemplateForm key={String(props.id)} {...props} existing={existing} />;
}

function TemplateForm({ templates, existing, onSaved, onDeleted, onClose, onSessionExpired }: EditProps & { existing: Template | undefined }) {
  // The form starts from the saved template and isn't changed by live updates while open.
  const [name, setName] = useState(existing?.name ?? "");
  const [body, setBody] = useState(existing?.body ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  /** Set once saved or deleted, so leaving the page then doesn't ask about unsaved changes. */
  const done = useRef(false);

  const changed = existing ? body !== existing.body : name !== "" || body !== "";
  useAskBeforeNavigating(() =>
    changed && !done.current ? `Leave without saving ${existing ? "your changes to this template" : "this new template"}?` : undefined,
  );

  const tidied = tidyTemplateBody(body);
  const lines = templateLineCount(tidied);

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      done.current = true;
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setError(`${failure}: ${err instanceof Error ? err.message : String(err)}`);
      setBusy(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const check = validateTemplate({ name, body }, templates, existing);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    void run(async () => {
      onSaved(existing ? await api.updateTemplate(existing.id, check.template) : await api.addTemplate(check.template));
    }, "The template wasn't saved");
  }

  function remove() {
    if (!existing) return;
    setConfirmingDelete(false);
    void run(async () => {
      await api.deleteTemplate(existing.id);
      onDeleted(existing.id);
    }, "The template wasn't deleted");
  }

  return (
    <main className="settings-page template-page">
      <h1>{existing ? "Edit template" : "New template"}</h1>
      <form className="category-form" onSubmit={save}>
        {existing ? (
          <>
            <span className="template-name-label">Name</span>
            <p className="template-name">{existing.name}</p>
          </>
        ) : (
          <>
            <label htmlFor="template-name">Name</label>
            <input
              id="template-name"
              type="text"
              value={name}
              maxLength={TEMPLATE_NAME_MAX_LENGTH}
              autoComplete="off"
              autoFocus
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
            />
            <p className="hint">Up to {TEMPLATE_NAME_MAX_LENGTH} letters, numbers and spaces. A template's name can't be changed later.</p>
          </>
        )}

        <label htmlFor="template-body">Text</label>
        <textarea
          id="template-body"
          className="template-body"
          value={body}
          rows={14}
          autoFocus={existing !== undefined}
          disabled={busy}
          onChange={(event) => setBody(event.target.value)}
        />
        <p className="hint template-counts" aria-live="polite">
          {lines} of {TEMPLATE_LINES_MAX} lines · {tidied.length.toLocaleString("en-GB")} of {TEMPLATE_CHARACTERS_MAX.toLocaleString("en-GB")} characters
        </p>

        {error && (
          <p className="save-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-buttons">
          <button type="submit" disabled={busy}>
            Save
          </button>
          <button type="button" className="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          {existing && (
            <button type="button" className="button danger" disabled={busy} onClick={() => setConfirmingDelete(true)}>
              Delete
            </button>
          )}
        </div>
      </form>
      {confirmingDelete && existing && (
        <ConfirmDialog
          message={`Delete the template "${existing.name}"? Notes that already have it keep their copy.`}
          confirmLabel="Delete"
          danger
          onConfirm={remove}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </main>
  );
}
