import { type RefObject, useEffect, useRef, useState } from 'react';

import Link from '@/components/ui/Link';
import cx from '@/utils/cx';

import { FullscreenFigure } from './FullscreenFigure';

/** How an event starts: someone does something, or the platform does it by itself. */
const triggers = {
  action: { iconClass: 'fr-icon-user-fill', title: "Action d'une personne" },
  automatic: { iconClass: 'fr-icon-settings-5-fill', title: 'Déclenchement automatique' },
} as const;

/** The roles of a timeline, with the badge that names them: as the one who triggers an event, or as the recipient of an email. */
const timelineRoles = {
  admin: { badgeClass: 'fr-badge--purple-glycine', label: 'Équipe FCU', recipientLabel: 'Équipe FCU', trigger: triggers.action },
  automatique: { badgeClass: '', label: 'Automatique', recipientLabel: 'Automatique', trigger: triggers.automatic },
  ccrt: { badgeClass: 'fr-badge--pink-tuile', label: 'CCRT', recipientLabel: 'CCRT', trigger: triggers.action },
  demandeur: { badgeClass: 'fr-badge--green-menthe', label: 'Demandeur', recipientLabel: 'Demandeur', trigger: triggers.action },
  gestionnaire: { badgeClass: 'fr-badge--blue-ecume', label: 'Gestionnaire', recipientLabel: 'Gestionnaires', trigger: triggers.action },
} as const;
type TimelineRole = keyof typeof timelineRoles;

export type TimelineEmail = {
  to: TimelineRole;
  label: string;
  /** Key of the email in the registry, for the link to its template. */
  emailType: string;
};

export type TimelineEvent = {
  actor: TimelineRole;
  /**
   * What happens. An automatic event names its trigger: the rhythm, what it looks for, then the account setting it depends on.
   */
  label: string;
  emails?: TimelineEmail[];
};

/**
 * Events that are the cases of one same step (a daily or a weekly notification): one line each, and the lines join again before
 * what follows. Not as the first step of a branch, where the fork of the branch already stands.
 */
export type TimelineAlternatives = {
  alternatives: TimelineEvent[];
};

export type TimelineLine = {
  events: (TimelineEvent | TimelineAlternatives)[];
  /**
   * Alternative continuations after the last event, told by their events only: the first one goes on along the same line,
   * the others start below it. A branch can fork again.
   */
  branches?: TimelineLine[];
};

export type TimelineTrack = TimelineLine & {
  title: string;
};

type TimelineProps = {
  tracks: TimelineTrack[];
};

/**
 * Horizontal timelines of the documentation. Each event hangs under its point of the line with a dotted connector: who triggers it
 * (with a pictogram telling an action from an automatic trigger), then a card per email it sends, with its recipient.
 * A line can fork into branches, one per case, and a branch can fork again. A step can also split into alternatives that join again.
 * The workflow is drawn in solid lines, down to the forks and along each branch; dotted lines only tie an event to its point.
 * The figure leaves the article column to span the window, where it is centred, and scrolls horizontally when that is still too narrow.
 */
export function Timeline({ tracks }: TimelineProps) {
  const columnRef = useRef<HTMLDivElement>(null);
  const windowSpan = useWindowSpan(columnRef);

  return (
    <div ref={columnRef}>
      {/* the only computed values: the article column is much narrower than a timeline */}
      <div style={windowSpan}>
        <FullscreenFigure>
          <div className="flex flex-col gap-8 overflow-x-auto pb-2">
            {tracks.map((track) => (
              <TimelineTrackGrid key={track.title} track={track} />
            ))}
          </div>
        </FullscreenFigure>
      </div>
    </div>
  );
}

/** Space kept between the figure and each edge of the window. */
const WINDOW_MARGIN = 24;

/**
 * Width and left offset that make a block span the window from the column it sits in, undefined until measured in the browser.
 * The block then covers what is beside its column (the side menu of the documentation): place it lower than that.
 */
const useWindowSpan = (columnRef: RefObject<HTMLElement | null>) => {
  const [windowSpan, setWindowSpan] = useState<{ marginLeft: number; width: number }>();

  // measured on mount and on every resize: the position of the column depends on the page layout
  useEffect(() => {
    const measure = () => {
      if (columnRef.current) {
        setWindowSpan({
          marginLeft: WINDOW_MARGIN - columnRef.current.getBoundingClientRect().left,
          width: document.documentElement.clientWidth - 2 * WINDOW_MARGIN,
        });
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [columnRef]);

  return windowSpan;
};

/** What one cell of the grid of a track draws. */
type GridCell = {
  event?: TimelineEvent;
  /** End of a line that does not fork. */
  hasArrow?: boolean;
  /** Vertical part of a fork, along the left edge of the cell. */
  hasTrunk?: boolean;
  /** Detour hanging under the line of an alternative: it leaves the line, carries the line of the next alternative, then joins again. */
  hasDetour?: boolean;
  /** Detour of the last alternative: its corners are rounded, so that it reads as a path and not as a frame. */
  isDetourEnd?: boolean;
  /** Alternative whose line is drawn by the detour of the one above. */
  isOnDetour?: boolean;
  /** Short stretch of line without event, where alternatives have joined again. */
  isJoint?: boolean;
};
type PlacedCell = GridCell & { row: number; column: number };

/**
 * Places a line on the grid from the given cell, then its branches to the right of its last event: the first branch on the same row,
 * each next one under everything the previous one needed. Returns the cells to draw and the first row left free.
 * Alternatives share one column, one row each from the row of the line, followed by a joint column where the line resumes.
 */
const placeLine = (line: TimelineLine, row: number, column: number): { cells: PlacedCell[]; nextRow: number } => {
  const steps = line.events.reduce<{ cells: PlacedCell[]; nextColumn: number; nextRow: number }>(
    (placed, step, index) => {
      const hasArrow = !line.branches && index === line.events.length - 1;
      if (!('alternatives' in step)) {
        return {
          cells: [...placed.cells, { column: placed.nextColumn, event: step, hasArrow, row }],
          nextColumn: placed.nextColumn + 1,
          nextRow: placed.nextRow,
        };
      }
      const lastIndex = step.alternatives.length - 1;
      const alternativeCells = step.alternatives.map((event, alternativeIndex) => ({
        column: placed.nextColumn,
        event,
        hasDetour: alternativeIndex < lastIndex,
        isDetourEnd: alternativeIndex === lastIndex - 1,
        isOnDetour: alternativeIndex > 0,
        row: row + alternativeIndex,
      }));
      return {
        cells: [...placed.cells, ...alternativeCells, { column: placed.nextColumn + 1, hasArrow, isJoint: true, row }],
        nextColumn: placed.nextColumn + 2,
        nextRow: Math.max(placed.nextRow, row + step.alternatives.length),
      };
    },
    { cells: [], nextColumn: column, nextRow: row + 1 }
  );
  if (!line.branches) {
    return { cells: steps.cells, nextRow: steps.nextRow };
  }

  const branchColumn = steps.nextColumn;
  const branches = line.branches.reduce<{ cells: PlacedCell[]; nextRow: number; lastBranchRow: number }>(
    (placed, branch) => {
      const branchPlacement = placeLine(branch, placed.nextRow, branchColumn);
      return { cells: [...placed.cells, ...branchPlacement.cells], lastBranchRow: placed.nextRow, nextRow: branchPlacement.nextRow };
    },
    { cells: [], lastBranchRow: row, nextRow: row }
  );
  // the trunk of the fork runs from the line down to its last branch
  const trunkCells = Array.from({ length: branches.lastBranchRow - row }, (_, index) => ({
    column: branchColumn,
    hasTrunk: true,
    row: row + index,
  }));

  return { cells: [...steps.cells, ...branches.cells, ...trunkCells], nextRow: Math.max(steps.nextRow, branches.nextRow) };
};

type TimelineTrackGridProps = {
  track: TimelineTrack;
};

/**
 * One track: its line and all its branches, laid out on a grid that keeps the columns of every line aligned.
 */
function TimelineTrackGrid({ track }: TimelineTrackGridProps) {
  const placement = placeLine(track, 0, 0);
  const columnCount = Math.max(...placement.cells.map((cell) => cell.column)) + 1;
  // a branch start is both an event and a part of the trunk: the two are merged
  const cellsByPosition = Map.groupBy(placement.cells, (cell) => `${cell.row}:${cell.column}`);

  return (
    // as wide as its columns need, centred in the figure
    <section className="mx-auto w-fit max-w-full">
      <p className="mb-4 text-sm font-bold">{track.title}</p>
      <div
        className="grid pt-2"
        // the number of columns depends on the track; each one is as wide as its widest event needs, up to a limit
        style={{ gridTemplateColumns: `repeat(${columnCount}, fit-content(16rem))` }}
      >
        {Array.from({ length: placement.nextRow * columnCount }, (_, index) => {
          const position = `${Math.floor(index / columnCount)}:${index % columnCount}`;
          return <TimelineCell key={position} cell={Object.assign({}, ...(cellsByPosition.get(position) ?? []))} />;
        })}
      </div>
    </section>
  );
}

type TimelineCellProps = {
  cell: GridCell;
};

/**
 * One cell of a track: an event on its line (its point, who triggers it, a card per email it sends), a part of a fork, the stretch
 * of line after alternatives, or nothing.
 */
function TimelineCell({ cell }: TimelineCellProps) {
  const trunk = cell.hasTrunk && <span className="absolute left-0 top-0 h-full border-l-2 border-(--border-plain-grey)" />;
  // reaches the top of the next row, where its bottom edge stands for the line of the next alternative
  const detour = cell.hasDetour && (
    <span
      className={cx(
        'pointer-events-none absolute inset-x-0 top-0 -bottom-0.5 border-x-2 border-b-2 border-(--border-plain-grey)',
        cell.isDetourEnd && 'rounded-b-2xl'
      )}
    />
  );
  const arrow = cell.hasArrow && (
    <span className="absolute right-0 -top-1.5 border-y-5 border-l-10 border-y-transparent border-l-(--border-plain-grey)" />
  );
  if (!cell.event) {
    return (
      <div className={cx('relative', cell.isJoint && 'min-w-10 border-t-2 border-(--border-plain-grey)')}>
        {trunk}
        {arrow}
      </div>
    );
  }
  const role = timelineRoles[cell.event.actor];

  return (
    <div className={cx('relative min-w-32 border-t-2 pb-8 pr-6', cell.isOnDetour ? 'border-transparent' : 'border-(--border-plain-grey)')}>
      {trunk}
      {detour}
      <span className="absolute -top-1.25 left-5 size-2 rounded-full bg-(--text-default-grey)" />
      {arrow}
      <span className="ml-5.75 block h-8 border-l border-dashed border-(--border-plain-grey)" />
      <div className="flex flex-col gap-2 pl-4">
        <div>
          <p className="m-0 flex items-center gap-1.5">
            <span className={cx('fr-icon--sm', role.trigger.iconClass)} title={role.trigger.title} aria-hidden="true" />
            <RoleBadge role={cell.event.actor} />
          </p>
          <p className="m-0 mt-1.5 text-sm font-medium">{cell.event.label}</p>
        </div>
        {cell.event.emails?.map((email) => (
          <div key={email.emailType} className="border border-[#00a8e8] bg-[#00a8e8]/15 p-2">
            <p className="m-0 flex flex-wrap items-center gap-1 text-xs font-bold">
              <span className="fr-icon-mail-line fr-icon--sm" aria-hidden="true" />
              <span className="fr-sr-only">Email à</span>
              <RoleBadge role={email.to} isRecipient />
            </p>
            <p className="m-0 mt-1 text-sm">
              <Link href={`/admin/emails?type=${email.emailType}`}>{email.label}</Link>
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

type RoleBadgeProps = {
  role: TimelineRole;
  isRecipient?: boolean;
};

/**
 * Coloured name of a role, the same whether it triggers an event or receives an email.
 */
function RoleBadge({ role, isRecipient = false }: RoleBadgeProps) {
  return (
    <span className={cx('fr-badge fr-badge--sm fr-badge--no-icon', timelineRoles[role].badgeClass)}>
      {isRecipient ? timelineRoles[role].recipientLabel : timelineRoles[role].label}
    </span>
  );
}
