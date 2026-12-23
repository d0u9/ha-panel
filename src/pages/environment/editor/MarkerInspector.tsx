import { ArrowDown, ArrowUp, Star, X } from "lucide-react";
import { type ChangeEvent, type FocusEvent, type KeyboardEvent, useRef } from "react";
import { fill } from "../../../core/text";
import { useEntity } from "../../../ha/home";
import { memberDragType } from "../EntityPanel";
import { drawOrder, markerForMember, type PlanMarker } from "../layout/model";
import {
  addMember,
  renameMarker,
  reorderMarkers,
  reorderMembers,
  replaceMember,
} from "../layout/operations";
import labels from "./en.json";
import type { Editor } from "./useLayoutEditor";

type Props = { editor: Editor; marker: PlanMarker };

function MemberOrder({ editor, marker, index }: { index: number } & Props) {
  const member = marker.members[index];
  const about = (label: string) => fill(label, { member });
  function order(to: number) {
    editor.edit((l) => reorderMembers(l, member, to));
  }
  return (
    <>
      <button
        type="button"
        className="panel-control"
        aria-label={about(labels.memberPrimary)}
        aria-pressed={index === 0}
        disabled={index === 0}
        onClick={() => order(0)}
      >
        <Star size={13} />
        {index === 0 ? labels.primary : labels.makePrimary}
      </button>
      <button
        type="button"
        className="panel-control"
        aria-label={about(labels.memberUp)}
        disabled={index === 0}
        onClick={() => order(index - 1)}
      >
        <ArrowUp size={14} />
      </button>
      <button
        type="button"
        className="panel-control"
        aria-label={about(labels.memberDown)}
        disabled={index === marker.members.length - 1}
        onClick={() => order(index + 1)}
      >
        <ArrowDown size={14} />
      </button>
    </>
  );
}

function Member({ editor, marker, index }: { index: number } & Props) {
  const member = marker.members[index];
  const missing = !useEntity(member);
  const next = editor.entity;
  const canReplace = next && !markerForMember(editor.layout, next);
  return (
    <li className="grid gap-1 py-1">
      <button
        type="button"
        disabled={missing || marker.members.length === 1}
        onClick={() => editor.split(member)}
        className="cursor-grab break-all text-left text-sm"
        draggable
        onDragStart={(e) => e.dataTransfer.setData(memberDragType, member)}
      >
        {member}
        {missing && ` · ${labels.memberMissing}`}
      </button>
      <div className="flex flex-wrap gap-1">
        <MemberOrder editor={editor} marker={marker} index={index} />
        {!missing && marker.members.length > 1 && (
          <button className="panel-control" type="button" onClick={() => editor.split(member)}>
            {labels.split}
          </button>
        )}
        {canReplace && (
          <button
            type="button"
            className="panel-control"
            onClick={() => {
              if (editor.editEntity(next, (l) => replaceMember(l, member, next)))
                editor.select(marker.id);
            }}
          >
            {labels.replace}
          </button>
        )}
        <button
          type="button"
          className="panel-control"
          aria-label={fill(labels.memberRemove, { member })}
          onClick={() => editor.removeMember(member)}
        >
          <X size={14} />
        </button>
      </div>
    </li>
  );
}

function Layers({ editor, marker }: Props) {
  const { index, last } = drawOrder(editor.layout, marker.id);
  return (
    <div className="flex flex-wrap gap-1">
      {(
        [
          [labels.back, 0],
          [labels.lower, index - 1],
          [labels.raise, index + 1],
          [labels.front, last],
        ] as const
      ).map(([label, to]) => (
        <button
          type="button"
          className="panel-control"
          key={label}
          disabled={to === index || to < 0 || to > last}
          onClick={() => editor.edit((l) => reorderMarkers(l, marker.id, to))}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// Write on input because selecting another marker can unmount the field before blur.
export function useNameInput(marker: PlanMarker, editor: Pick<Editor, "edit" | "cancel">) {
  const session = useRef({ name: marker.name });
  return {
    defaultValue: marker.name ?? "",
    onFocus: () => {
      session.current = { name: marker.name };
    },
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const value = event.currentTarget.value;
      editor.edit((l) => renameMarker(l, marker.id, value), session.current);
    },
    onBlur: (event: FocusEvent<HTMLInputElement>) => {
      event.currentTarget.value = event.currentTarget.value.trim();
    },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") {
        editor.cancel(session.current);
        event.currentTarget.value = session.current.name ?? "";
      }
      if (event.key === "Escape" || event.key === "Enter") event.currentTarget.blur();
    },
  };
}

export function MarkerInspector({ editor, marker }: Props) {
  const nameInput = useNameInput(marker, editor);
  const member = editor.entity;
  const source = member ? markerForMember(editor.layout, member) : undefined;
  return (
    <section
      aria-label={labels.marker}
      className="panel-card grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="truncate font-semibold">{marker.id}</h2>
        <button
          type="button"
          className="panel-control"
          aria-label={labels.closeMarker}
          onClick={() => editor.select()}
        >
          <X size={15} />
        </button>
      </div>
      <input
        key={marker.id}
        className="entity-search pl-3"
        aria-label={labels.markerName}
        placeholder={labels.usePrimaryName}
        {...nameInput}
      />
      <Layers editor={editor} marker={marker} />
      {member && source?.id !== marker.id && (
        <button
          className="panel-control break-all"
          type="button"
          onClick={() => {
            if (editor.editEntity(member, (l) => addMember(l, marker.id, member)))
              editor.select(marker.id);
          }}
        >
          {source ? labels.transfer : labels.add} {member}
        </button>
      )}
      <ol>
        {marker.members.map((id, index) => (
          <Member key={id} editor={editor} marker={marker} index={index} />
        ))}
      </ol>
      <button type="button" className="panel-control" onClick={() => editor.remove(marker.id)}>
        {labels.removeMarker}
      </button>
    </section>
  );
}
