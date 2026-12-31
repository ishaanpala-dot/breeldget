"use client";

import { type FormEvent, type ReactNode, useState } from "react";
import { ProjectSettingsFields } from "@/components/projects/ProjectSettingsFields";
import { Button } from "@/components/shared/Button";
import { Dialog } from "@/components/shared/Dialog";
import { controlClass, Field } from "@/components/shared/Field";
import {
  DEFAULT_PROJECT_SETTINGS,
  type Project,
  projectNameSchema,
} from "@/features/projects/schema";
import { createProject, deleteProject, updateProject } from "@/lib/api/projectsClient";
import { useSubmit } from "@/components/shared/useSubmit";

type DialogProps = { onClose: () => void; onRestoreFocus: () => void };

function DialogForm({
  busy,
  onSubmit,
  onClose,
  submit,
  children,
}: {
  busy: boolean;
  onSubmit: () => void;
  onClose: () => void;
  submit: ReactNode;
  children: ReactNode;
}) {
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {children}
      <div className="mt-2 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        {submit}
      </div>
    </form>
  );
}

function getNameError(name: string): string | null {
  return projectNameSchema.safeParse(name).error?.issues[0]?.message ?? null;
}

export function CreateProjectDialog({
  onCreated,
  onClose,
  onRestoreFocus,
}: DialogProps & { onCreated: (project: Project) => void }) {
  const [name, setName] = useState("");
  const [settings, setSettings] = useState(DEFAULT_PROJECT_SETTINGS);
  const { busy, error, setError, submit } = useSubmit();

  function handleSubmit() {
    const nameError = getNameError(name);
    if (nameError) return setError(nameError);
    void submit(async () => onCreated(await createProject({ name, settings })));
  }

  return (
    <Dialog title="New project" busy={busy} onClose={onClose} onRestoreFocus={onRestoreFocus}>
      <DialogForm
        busy={busy}
        onClose={onClose}
        onSubmit={handleSubmit}
        submit={
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? "Creating…" : "Create project"}
          </Button>
        }
      >
        <Field label="Name" error={error}>
          {(props) => (
            <input
              {...props}
              className={controlClass}
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="off"
            />
          )}
        </Field>
        <ProjectSettingsFields
          settings={settings}
          onChange={(change) => setSettings((current) => ({ ...current, ...change }))}
        />
      </DialogForm>
    </Dialog>
  );
}

export function RenameProjectDialog({
  project,
  onRenamed,
  onClose,
  onRestoreFocus,
}: DialogProps & { project: Project; onRenamed: (project: Project) => void }) {
  const [name, setName] = useState(project.name);
  const { busy, error, setError, submit } = useSubmit();

  function handleSubmit() {
    const nameError = getNameError(name);
    if (nameError) return setError(nameError);
    if (name.trim() === project.name) return onClose();
    void submit(async () => onRenamed(await updateProject(project.id, { name })));
  }

  return (
    <Dialog title="Rename project" busy={busy} onClose={onClose} onRestoreFocus={onRestoreFocus}>
      <DialogForm
        busy={busy}
        onClose={onClose}
        onSubmit={handleSubmit}
        submit={
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? "Renaming…" : "Rename"}
          </Button>
        }
      >
        <Field label="Name" error={error}>
          {(props) => (
            <input
              {...props}
              className={controlClass}
              value={name}
              onChange={(event) => setName(event.target.value)}
              onFocus={(event) => event.target.select()}
              autoComplete="off"
            />
          )}
        </Field>
      </DialogForm>
    </Dialog>
  );
}

export function DeleteProjectDialog({
  project,
  onDeleted,
  onClose,
  onRestoreFocus,
}: DialogProps & { project: Project; onDeleted: (result: { filesRemoved: boolean }) => void }) {
  const [typed, setTyped] = useState("");
  const { busy, error, submit } = useSubmit();
  const matches = typed.trim() === project.name;

  return (
    <Dialog
      title={`Delete “${project.name}”?`}
      description="This permanently removes the project and everything Breeldget stores for it, including imported media and exports. Your original files elsewhere on this computer aren’t touched. You can’t undo this."
      busy={busy}
      onClose={onClose}
      onRestoreFocus={onRestoreFocus}
    >
      <DialogForm
        busy={busy}
        onClose={onClose}
        onSubmit={() => {
          if (matches) void submit(async () => onDeleted(await deleteProject(project.id)));
        }}
        submit={
          <Button type="submit" variant="danger" disabled={!matches || busy}>
            {busy ? "Deleting…" : "Delete project"}
          </Button>
        }
      >
        <Field label="Type the project name to confirm" error={error}>
          {(props) => (
            <input
              {...props}
              className={controlClass}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          )}
        </Field>
      </DialogForm>
    </Dialog>
  );
}
