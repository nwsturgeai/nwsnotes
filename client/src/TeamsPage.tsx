import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  DISPLAY_NAME_MAX_LENGTH,
  LOGIN_NAME_MAX_LENGTH,
  NOTE_LIMIT_MAX,
  TEAM_INITIALS_RULE,
  isValidLoginName,
  validInitials,
  type Me,
  type TeamMember,
  type TeamRole,
  type TeamSummary,
} from "@nwsnotes/shared";
import { ApiError, api } from "./api";
import { ConfirmDialog } from "./ConfirmDialog";
import "./TeamsPage.css";

interface Props {
  me: Me;
  /** Goes up each time the server says something may have changed (someone else changed a team): the list is loaded again. */
  liveChanges: number;
  /** Switches to a team's notes. */
  onOpen: (teamId: number) => void;
  /** Opens a team's Settings (its team admins, and the site admin). */
  onSettings: (teamId: number) => void;
  onSessionExpired: () => void;
}

const ROLE_LABEL: Record<TeamRole, string> = { admin: "Team admin", member: "Member" };

/** By name, as the server lists them (so a team added or changed here goes where a reload would put it). */
const byName = (a: TeamSummary, b: TeamSummary) => a.displayName.localeCompare(b.displayName) || a.id - b.id;

/** The name and initials boxes, for creating a team and for editing one. */
function TeamFields({
  idPrefix,
  displayName,
  initials,
  onDisplayName,
  onInitials,
  disabled,
}: {
  idPrefix: string;
  displayName: string;
  initials: string;
  onDisplayName: (value: string) => void;
  onInitials: (value: string) => void;
  disabled: boolean;
}) {
  return (
    <>
      <label htmlFor={`${idPrefix}-team-name`}>Team name</label>
      <input
        id={`${idPrefix}-team-name`}
        type="text"
        value={displayName}
        maxLength={DISPLAY_NAME_MAX_LENGTH}
        autoComplete="off"
        disabled={disabled}
        onChange={(event) => onDisplayName(event.target.value)}
      />
      <label htmlFor={`${idPrefix}-team-initials`}>Initials</label>
      <input
        id={`${idPrefix}-team-initials`}
        className="initials-input"
        type="text"
        value={initials}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        disabled={disabled}
        onChange={(event) => onInitials(event.target.value)}
      />
      <p className="hint">Up to 3 letters, numbers or symbols, with no spaces. Shown on the button at the top right while you look at the team's notes.</p>
    </>
  );
}

/** A team's name and initials, checked as the server checks them: the message to show, or the tidied values. */
function checkedTeam(displayName: string, initials: string): { error: string } | { displayName: string; initials: string } {
  const name = displayName.trim();
  if (name === "") return { error: "Please enter the team's name." };
  const tidy = validInitials(initials);
  if (tidy === undefined) return { error: TEAM_INITIALS_RULE };
  return { displayName: name, initials: tidy };
}

/** What may be confirmed in a pop-up: taking someone out of a team, or leaving it. */
type Confirming = { kind: "remove"; team: TeamSummary; member: TeamMember } | { kind: "leave"; team: TeamSummary };

/**
 * One team on the Teams page: who is in it, and, for its team admins (and the site admin), changing its
 * name and initials, adding people, changing their roles and removing them.
 */
function TeamItem({
  team,
  me,
  busy,
  run,
  onChanged,
  onConfirm,
  failure,
  onOpen,
  onSettings,
}: Pick<Props, "onOpen" | "onSettings"> & {
  team: TeamSummary;
  me: Me;
  busy: boolean;
  /** Runs a change, showing any error under this team. Resolves to whether it worked. */
  run: (teamId: number, action: () => Promise<void>) => Promise<boolean>;
  onChanged: (team: TeamSummary) => void;
  onConfirm: (confirming: Confirming) => void;
  /** The server's answer to the last change to this team, when it failed. */
  failure?: string;
}) {
  const manages = team.role === "admin" || me.admin;
  /** The name, initials and (the site admin's) note limit being edited. */
  const [editing, setEditing] = useState<{ displayName: string; initials: string; noteLimit: string }>();
  const [loginName, setLoginName] = useState("");
  const [role, setRole] = useState<TeamRole>("member");
  const [problem, setProblem] = useState<string>();
  const prefix = `team-${team.id}`;

  function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !editing) return;
    const checked = checkedTeam(editing.displayName, editing.initials);
    if ("error" in checked) {
      setProblem(checked.error);
      return;
    }
    setProblem(undefined);
    const noteLimit = Number(editing.noteLimit);
    void run(team.id, async () => {
      onChanged(await api.updateTeam(team.id, { ...checked, ...(me.admin && noteLimit !== team.noteLimit && { noteLimit }) }));
      setEditing(undefined);
    });
  }

  function add(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!isValidLoginName(loginName.trim())) {
      setProblem("Please enter their email address, e.g. pat@example.com.");
      return;
    }
    setProblem(undefined);
    void run(team.id, async () => {
      onChanged(await api.addTeamMember(team.id, { loginName: loginName.trim(), role }));
      setLoginName("");
      setRole("member");
    });
  }

  return (
    <li>
      <div className="user-names">
        <span className="team-initials" aria-hidden="true">
          {team.initials}
        </span>{" "}
        <strong>{team.displayName}</strong>
        {team.role && <span className="user-label">{ROLE_LABEL[team.role]}</span>}
        {!team.role && <span className="user-label off">Not in it</span>}
      </div>
      {me.admin && <p className="user-details">Note limit: {team.noteLimit.toLocaleString("en-GB")}</p>}

      {editing ? (
        <form className="category-form" onSubmit={save} noValidate aria-label={`Edit ${team.displayName}`}>
          <TeamFields
            idPrefix={prefix}
            displayName={editing.displayName}
            initials={editing.initials}
            onDisplayName={(displayName) => setEditing({ ...editing, displayName })}
            onInitials={(initials) => setEditing({ ...editing, initials })}
            disabled={busy}
          />
          {me.admin && (
            <>
              <label htmlFor={`${prefix}-note-limit`}>Note limit</label>
              <input
                id={`${prefix}-note-limit`}
                type="number"
                inputMode="numeric"
                min={1}
                max={NOTE_LIMIT_MAX}
                step={1}
                value={editing.noteLimit}
                disabled={busy}
                onChange={(event) => setEditing({ ...editing, noteLimit: event.target.value })}
              />
            </>
          )}
          <div className="form-buttons">
            <button type="submit" disabled={busy}>
              Save
            </button>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => {
                setEditing(undefined);
                setProblem(undefined);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        (manages || team.role) && (
          <div className="lifetime-buttons">
            {/* Only for those in it: the site admin can't see the notes of a team they're not in. */}
            {team.role && (
              <button type="button" className="button" onClick={() => onOpen(team.id)}>
                Open
              </button>
            )}
            {manages && (
              <>
                <button type="button" className="button" onClick={() => onSettings(team.id)}>
                  Settings
                </button>
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => setEditing({ displayName: team.displayName, initials: team.initials, noteLimit: String(team.noteLimit) })}
                >
                  Edit name and initials
                </button>
              </>
            )}
          </div>
        )
      )}

      <h3 className="team-members-heading">Who is in it</h3>
      <ul className="team-members" aria-label={`Who is in ${team.displayName}`}>
        {team.members.map((member) => (
          <li key={member.userId}>
            <span className="team-member-name">
              <strong>{member.displayName}</strong> <span className="user-login">{member.loginName}</span>
            </span>
            {manages ? (
              <span className="team-member-controls">
                <select
                  aria-label={`${member.displayName}'s role`}
                  value={member.role}
                  disabled={busy}
                  onChange={(event) => {
                    const next = event.target.value as TeamRole;
                    void run(team.id, async () => onChanged(await api.setTeamRole(team.id, member.userId, next)));
                  }}
                >
                  <option value="admin">{ROLE_LABEL.admin}</option>
                  <option value="member">{ROLE_LABEL.member}</option>
                </select>
                {member.userId !== me.id && (
                  <button type="button" className="button" disabled={busy} onClick={() => onConfirm({ kind: "remove", team, member })}>
                    Remove
                  </button>
                )}
              </span>
            ) : (
              <span className="user-label">{ROLE_LABEL[member.role]}</span>
            )}
          </li>
        ))}
      </ul>

      {manages && (
        <form className="category-form team-add" onSubmit={add} noValidate aria-label={`Add someone to ${team.displayName}`}>
          <label htmlFor={`${prefix}-add-email`}>Add someone by their email</label>
          <input
            id={`${prefix}-add-email`}
            type="text"
            inputMode="email"
            value={loginName}
            maxLength={LOGIN_NAME_MAX_LENGTH}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            disabled={busy}
            onChange={(event) => setLoginName(event.target.value)}
          />
          <label htmlFor={`${prefix}-add-role`}>As</label>
          <select id={`${prefix}-add-role`} value={role} disabled={busy} onChange={(event) => setRole(event.target.value as TeamRole)}>
            <option value="member">{ROLE_LABEL.member}</option>
            <option value="admin">{ROLE_LABEL.admin}</option>
          </select>
          <p className="hint">They need an nwsnotes account already. They're added straight away, and emailed a link to the team's notes.</p>
          <div className="form-buttons">
            <button type="submit" disabled={busy || loginName.trim() === ""}>
              Add
            </button>
          </div>
        </form>
      )}

      {(problem ?? failure) && (
        <p className="save-error" role="alert">
          {problem ?? failure}
        </p>
      )}

      {team.role && (
        <div className="lifetime-buttons">
          <button type="button" className="button" disabled={busy} onClick={() => onConfirm({ kind: "leave", team })}>
            Leave team
          </button>
        </div>
      )}
    </li>
  );
}

/**
 * The Teams page (see Specs/teams.md): the teams you're in, creating one, and, for its team admins, changing
 * a team's name, initials and who is in it. The site admin can also show every team, and manage any of them.
 */
export function TeamsPage({ me, liveChanges, onOpen, onSettings, onSessionExpired }: Props) {
  const [teams, setTeams] = useState<TeamSummary[]>();
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  /** A failure, and where to show it: under a team, by creating one, or at the top (loading). */
  const [error, setError] = useState<{ where: number | "create" | "list"; message: string }>();
  const [newName, setNewName] = useState("");
  const [newInitials, setNewInitials] = useState("");
  const [confirming, setConfirming] = useState<Confirming>();

  const failed = useCallback(
    (where: number | "create" | "list", err: unknown) => {
      if (err instanceof ApiError && err.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setError({ where, message: err instanceof Error ? err.message : String(err) });
    },
    [onSessionExpired],
  );

  const load = useCallback(async () => {
    try {
      setTeams(await api.teams(showAll));
    } catch (err) {
      failed("list", err);
    }
  }, [showAll, failed]);

  // Loaded again when a team changes elsewhere (a live update), and on "Show all teams".
  useEffect(() => {
    void load();
  }, [load, liveChanges]);

  async function run(where: number | "create", action: () => Promise<void>): Promise<boolean> {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      return true;
    } catch (err) {
      failed(where, err);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const replace = (team: TeamSummary) => setTeams((list) => list?.map((t) => (t.id === team.id ? team : t)).sort(byName));

  function create(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const checked = checkedTeam(newName, newInitials);
    if ("error" in checked) {
      setError({ where: "create", message: checked.error });
      return;
    }
    void run("create", async () => {
      const team = await api.createTeam(checked);
      setTeams((list) => [...(list ?? []).filter((t) => t.id !== team.id), team].sort(byName));
      setNewName("");
      setNewInitials("");
    });
  }

  function confirmed() {
    if (!confirming) return;
    const { team } = confirming;
    const userId = confirming.kind === "leave" ? me.id : confirming.member.userId;
    setConfirming(undefined);
    void run(team.id, async () => {
      await api.removeTeamMember(team.id, userId);
      await load();
    });
  }

  const errorAt = (where: number | "create" | "list") =>
    error?.where === where && (
      <p className="save-error" role="alert">
        {error.message}
      </p>
    );

  return (
    <main className="settings-page teams-page">
      <h1>Teams</h1>
      <p>
        A team has its own notes, which everyone in it can see and change. Its team admins can also change its name, initials, settings and who
        is in it.
      </p>
      {me.admin && !showAll && (
        <div className="lifetime-buttons">
          <button type="button" className="button" disabled={busy} onClick={() => setShowAll(true)}>
            Show all teams
          </button>
        </div>
      )}
      {me.admin && showAll && <p className="hint">Showing every team. As the admin, you can manage any of them, but only read the notes of those you're in.</p>}
      {errorAt("list")}
      {teams === undefined && !error && <p>Loading…</p>}
      {teams && teams.length === 0 && <p>{showAll ? "There are no teams yet." : "You're not in any teams yet."}</p>}
      {teams && teams.length > 0 && (
        <ul className="user-list team-list" aria-label="Teams">
          {teams.map((team) => (
            <TeamItem
              key={team.id}
              team={team}
              me={me}
              busy={busy}
              run={run}
              onChanged={replace}
              onConfirm={setConfirming}
              failure={error?.where === team.id ? error.message : undefined}
              onOpen={onOpen}
              onSettings={onSettings}
            />
          ))}
        </ul>
      )}

      <section>
        <h2>Create team</h2>
        <form className="category-form" onSubmit={create} noValidate>
          <TeamFields
            idPrefix="new"
            displayName={newName}
            initials={newInitials}
            onDisplayName={setNewName}
            onInitials={setNewInitials}
            disabled={busy}
          />
          <p className="hint">You'll be its team admin, and can then add other people.</p>
          {errorAt("create")}
          <div className="form-buttons">
            <button type="submit" disabled={busy}>
              Create
            </button>
          </div>
        </form>
      </section>

      {confirming && (
        <ConfirmDialog
          message={
            confirming.kind === "leave"
              ? `Leave ${confirming.team.displayName}? You'll no longer see its notes.`
              : `Remove ${confirming.member.displayName} from ${confirming.team.displayName}? They'll no longer see its notes.`
          }
          confirmLabel={confirming.kind === "leave" ? "Leave team" : "Remove"}
          onConfirm={confirmed}
          onCancel={() => setConfirming(undefined)}
        />
      )}
    </main>
  );
}
