import { type ReactNode, useId, useState } from "react";
import { usePanelFileAccess, usePanelImage } from "../../backend/panel-data";
import { useKeptScroll } from "../../core/kept-scroll";
import type { PageProps } from "../../core/subpage";
import { fill } from "../../core/text";
import { useViewState } from "../../core/view-state";
import { type EntityPolicyEditor, useEntityPolicyEditor } from "../../data/use-entity-policy";
import { useUser } from "../../ha/session";
import { SaveActions } from "../../theme/SaveActions";
import { EntityInteractions } from "./detail/EntityInteractions";
import { EmptyPlan } from "./EmptyPlan";
import { EntityPanel } from "./EntityPanel";
import { EnvironmentTabs, type EnvironmentView, isEnvironmentView } from "./EnvironmentTabs";
import { EnvironmentList, EnvironmentRoom } from "./EnvironmentViews";
import editorLabels from "./editor/en.json";
import { MarkerInspector } from "./editor/MarkerInspector";
import { EditActions } from "./editor/Toolbar";
import { type Editor, useLayoutEditor } from "./editor/useLayoutEditor";
import labels from "./en.json";
import type { Filter } from "./entities";
import { FloorPlan, PlanZoom } from "./FloorPlan";
import { RoomHistory } from "./history/RoomHistory";
import type { Layout } from "./layout/model";
import { addMember, type PlaceMember } from "./layout/operations";
import listLabels from "./list/en.json";
import { defaultLabelSize, isLabelSize, type LabelSize } from "./markers/display";
import { LabelSizeControl } from "./markers/LabelSizeControl";
import { downloadSection, layoutSection, layoutVersion, persistLayout } from "./transfer";
import { usePlanNavigation } from "./usePlanNavigation";

function Sidebar({ editor }: { editor: Editor }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-2 overflow-auto">
      {editor.marker && (
        <div className="max-h-[55%] shrink-0 overflow-auto">
          <MarkerInspector editor={editor} marker={editor.marker} />
        </div>
      )}
      <div className="grid min-h-48 flex-1 grid-rows-1">
        <EntityPanel
          layout={editor.layout}
          query={query}
          filter={filter}
          selected={editor.entity}
          onQuery={setQuery}
          onFilter={setFilter}
          onSelect={editor.pick}
          onRemove={editor.removeMember}
        />
      </div>
    </div>
  );
}

function placementHandler(
  editor: Editor,
  navigation: ReturnType<typeof usePlanNavigation>,
  placeEntity: PlaceMember,
) {
  return (id: string | undefined, x: number, y: number, target?: string, split = false) => {
    const member = id ?? editor.splitting ?? editor.entity;
    if (!member) return;
    if (target) {
      if (editor.editEntity(member, (l) => addMember(l, target, member))) editor.select(target);
      return;
    }
    const point = navigation.pointAt(x, y);
    if (!point) return;
    const detach = split || (id === undefined && !!editor.splitting);
    if (editor.editEntity(member, (l) => placeEntity(l, member, point, detach))) editor.select();
  };
}

function EditorNotices({ editor }: { editor: Editor }) {
  return (
    <>
      {editor.splitting && (
        <p role="status">{fill(labels.placeSplit, { member: editor.splitting })}</p>
      )}
      {editor.notice && (
        <p className="mb-3 text-sm text-muted" role="status">
          {editor.notice}
        </p>
      )}
    </>
  );
}

function FloorView({
  labelSize,
  admin,
  narrow,
  editor,
  navigation,
  imageUrl,
  imageFailed,
  onImageError,
  placeEntity,
}: {
  labelSize: LabelSize;
  admin: boolean;
  narrow: boolean;
  editor: Editor;
  navigation: ReturnType<typeof usePlanNavigation>;
  imageUrl: URL;
  imageFailed: boolean;
  onImageError: () => void;
  placeEntity: PlaceMember;
}) {
  const split = narrow ? "grid-rows-2" : "grid-rows-1 grid-cols-[minmax(0,2fr)_minmax(0,1fr)]";
  const drop = placementHandler(editor, navigation, placeEntity);
  return (
    <>
      <EditorNotices editor={editor} />
      <div className={`grid min-h-0 flex-1 gap-4 ${editor.editing ? split : "grid-rows-1"}`}>
        {imageFailed ? (
          <p className="floor-plan-canvas p-5 text-sm" role="alert">
            {fill(labels.imageFailed, { file: editor.layout.image.file })}
          </p>
        ) : (
          <FloorPlan
            key={imageUrl.href}
            labelSize={labelSize}
            imageUrl={imageUrl}
            layout={editor.layout}
            onError={onImageError}
            onImageSize={editor.imageSize}
            navigation={navigation}
            admin={admin}
            editing={editor.editing}
            selected={editor.selected}
            select={editor.select}
            drop={drop}
            move={editor.move}
            remove={editor.remove}
          />
        )}
        {editor.editing && <Sidebar editor={editor} />}
      </div>
    </>
  );
}

function EnvironmentEditActions({
  editor,
  folder,
  reload,
}: {
  editor: Editor;
  folder: URL;
  reload?: PageProps<Layout | null>["reload"];
}) {
  const access = usePanelFileAccess();
  return (
    <EditActions
      editor={editor}
      save={(layout, etag) =>
        persistLayout(
          (file, text, expected) => access.save(folder, file, text, expected),
          layout,
          etag,
        )
      }
      reload={async () => {
        const latest = await reload?.();
        if (latest?.status !== "ready" || !latest.value) throw new Error(editorLabels.loadFailed);
        return { layout: latest.value, version: layoutVersion(latest) };
      }}
      exportSection={() => downloadSection(access.exportPackage, layoutSection)}
    />
  );
}

/** One view's tab panel. Only a kept one stays mounted while another view is open. */
function ViewPanel({
  prefix,
  id,
  view,
  kept = false,
  children,
}: {
  prefix: string;
  id: EnvironmentView;
  view: EnvironmentView;
  kept?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      ref={useKeptScroll(`environment/${id}/scroll`)}
      id={`${prefix}-${id}-view`}
      role="tabpanel"
      aria-labelledby={`${prefix}-${id}-tab`}
      hidden={view !== id}
      className={kept ? "flex min-h-0 flex-1 flex-col" : "min-h-0 flex-1 overflow-auto"}
    >
      {(kept || view === id) && children}
    </div>
  );
}

function useFloorImage(editor: Editor, folder: URL, loaded: Layout) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const imagePath = new URL(encodeURIComponent(editor.layout.image.file), folder);
  const image = usePanelImage(imagePath, loaded);
  const imageUrl = image?.url ?? imagePath;
  const imageFailed = !!image && (!image.url || failedUrl === imageUrl.href);
  return { image, imageUrl, imageFailed, onImageError: () => setFailedUrl(imageUrl.href) };
}

function FloorActions({
  zoomable,
  labelSize,
  setLabelSize,
  navigation,
  admin,
  editor,
  folder,
  reload,
}: {
  zoomable: boolean;
  labelSize: LabelSize;
  setLabelSize: (size: LabelSize) => void;
  navigation: ReturnType<typeof usePlanNavigation>;
  admin: boolean;
} & Parameters<typeof EnvironmentEditActions>[0]) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {zoomable && (
        <>
          <LabelSizeControl value={labelSize} onChange={setLabelSize} />
          <PlanZoom navigation={navigation} />
        </>
      )}
      {admin && <EnvironmentEditActions editor={editor} folder={folder} reload={reload} />}
    </div>
  );
}

function useChosenView() {
  const [view, setView] = useViewState<EnvironmentView>(
    "environment/view",
    "floor",
    isEnvironmentView,
  );
  const [labelSize, setLabelSize] = useViewState<LabelSize>(
    "environment/label-size",
    defaultLabelSize,
    isLabelSize,
  );
  return { view, setView, labelSize, setLabelSize };
}

interface WorkspaceProps {
  loaded: Layout;
  version?: string;
  reload?: PageProps<Layout | null>["reload"];
  placeEntity: PlaceMember;
  folder: URL;
  narrow: boolean;
}

function EnvironmentWorkspace({
  loaded,
  version,
  reload,
  placeEntity,
  folder,
  narrow,
}: WorkspaceProps) {
  const admin = useUser()?.admin === true;
  const editor = useLayoutEditor({ layout: loaded, version }, admin);
  const policy = useEntityPolicyEditor(listLabels.saveHiddenFailed);
  const navigation = usePlanNavigation();
  const { image, imageUrl, imageFailed, onImageError } = useFloorImage(editor, folder, loaded);
  const { view, setView, labelSize, setLabelSize } = useChosenView();
  const prefix = useId();

  return (
    <EntityInteractions>
      <section className="flex min-h-0 flex-1 flex-col">
        <h1 className="sr-only">{labels.title}</h1>
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <EnvironmentTabs prefix={prefix} view={view} onSelect={setView} />
          {view === "floor" && (
            <FloorActions
              zoomable={!imageFailed}
              {...{ labelSize, setLabelSize, navigation, admin, editor, folder, reload }}
            />
          )}
          {admin && view.startsWith("room") && <PolicyActions policy={policy} />}
        </header>
        <ViewPanel prefix={prefix} id="floor" view={view} kept>
          {image ? (
            <FloorView
              {...{ labelSize, admin, narrow, editor, navigation, placeEntity }}
              {...{ imageUrl, imageFailed, onImageError }}
            />
          ) : (
            <p role="status">{labels.loading}</p>
          )}
        </ViewPanel>
        <ViewPanel prefix={prefix} id="room-history" view={view}>
          <RoomHistory layout={editor.layout} visible={policy.visible} />
        </ViewPanel>
        <ViewPanel prefix={prefix} id="list" view={view}>
          <EnvironmentList layout={editor.layout} admin={admin} />
        </ViewPanel>
        <ViewPanel prefix={prefix} id="room" view={view}>
          <EnvironmentRoom layout={editor.layout} admin={admin} policy={policy} />
        </ViewPanel>
      </section>
    </EntityInteractions>
  );
}

function PolicyActions({ policy }: { policy: EntityPolicyEditor }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {policy.error && (
        <p role="alert" className="text-sm">
          {policy.error}
        </p>
      )}
      <SaveActions
        dirty={policy.dirty}
        saveDisabled={!policy.dirty || !policy.canSave || policy.saving}
        onSave={() => void policy.save()}
        onDiscard={policy.discard}
      />
    </div>
  );
}

export function Environment({
  data,
  reload,
  narrow,
  placeEntity,
}: PageProps<Layout | null> & { placeEntity: PlaceMember }) {
  switch (data.status) {
    case "loading":
      return <p role="status">{labels.loadingPage}</p>;
    case "error":
      return <p role="alert">{data.message}</p>;
    case "ready":
      if (!data.value)
        return <EmptyPlan key={data.folder.href} folder={data.folder} reload={reload} />;
      return (
        <EnvironmentWorkspace
          key={data.folder.href}
          loaded={data.value}
          version={layoutVersion(data)}
          reload={reload}
          placeEntity={placeEntity}
          folder={data.folder}
          narrow={narrow}
        />
      );
  }
}
