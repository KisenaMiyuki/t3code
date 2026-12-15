import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { part, plural, T, useGT } from "gt-react";
import { useState } from "react";

import { environmentAtomList, environmentIdsKey } from "../../state/environmentAtomList";
import { projectEnvironment } from "../../state/projects";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

const purgePermissionsAtom = environmentAtomList(
  "web-checkpoint-ref-purge-permissions",
  projectEnvironment.purgeCheckpointRefs.permissionAtom,
);

export function CheckpointRefsSettings() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const { scope, targets, connectedEnvironments } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["checkpointRefs"]);
  const isProjectScope = scope.kind === "project" || scope.kind === "checkout";
  if (
    connectedEnvironments.length === 0 ||
    connectedEnvironments.some(
      (environment) =>
        environment.serverConfig?.environment.capabilities.checkpointRefControls !== true,
    )
  )
    return null;
  return (
    <>
      <SettingsRow
        serverScoped
        settingKeys={["checkpointRefs"]}
        mixed={mixed}
        {...searchableSetting("checkpoint-refs")}
        description={
          isProjectScope
            ? gt`Snapshot this project's files as hidden Git refs after each turn, for turn diffs and reverting files. When off, rewinds keep files as they are.`
            : gt`Snapshot files as hidden Git refs after each turn, for turn diffs and reverting files. When off, rewinds keep files as they are. Projects can override it.`
        }
        resetAction={
          settings.checkpointRefs ? null : (
            <SettingResetButton
              ariaLabel={gt`Reset checkpoint snapshots to default`}
              tooltip={gt`Turn checkpoint snapshots back on`}
              onClick={() => updateSettings({ checkpointRefs: true })}
            />
          )
        }
        control={
          <Switch
            aria-label={gt`Checkpoint snapshots`}
            mixed={mixed}
            checked={mixed ? false : settings.checkpointRefs}
            onCheckedChange={(enabled) => updateSettings({ checkpointRefs: enabled })}
          />
        }
      />
      {isProjectScope && (
        <PurgeCheckpointRefsRow
          targets={targets.flatMap((target) =>
            target.projectId === null
              ? []
              : [
                  {
                    environmentId: target.environmentId,
                    label: target.label,
                    projectId: target.projectId,
                  },
                ],
          )}
        />
      )}
    </>
  );
}

function PurgeCheckpointRefsRow({
  targets,
}: {
  readonly targets: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly projectId: ProjectId;
  }>;
}) {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const purge = useAtomCommand(projectEnvironment.purgeCheckpointRefs);
  const permissions = useAtomValue(
    purgePermissionsAtom(environmentIdsKey(targets.map(({ environmentId }) => environmentId))),
  );
  const allowed = targets.filter((_, index) => permissions[index] === true);

  const confirm = async () => {
    setBusy(true);
    let deleted = 0;
    await Promise.all(
      allowed.map(async (target) => {
        const result = await purge({
          environmentId: target.environmentId,
          input: { projectId: target.projectId },
        });
        if (result._tag === "Success") deleted += result.value.deletedRefs;
        else if (!isAtomCommandInterrupted(result))
          toastManager.add({
            type: "error",
            title: gt`Could not purge checkpoints on ${{ label: target.label }}`,
            description: String(squashAtomCommandFailure(result)),
          });
      }),
    );
    toastManager.add({
      type: "success",
      title: gt`${plural(
        { count: deleted },
        {
          one: part`Deleted ${{ count: deleted }} checkpoint ref`,
          other: part`Deleted ${{ count: deleted }} checkpoint refs`,
        },
      )}`,
    });
    setBusy(false);
    setConfirming(false);
  };

  return (
    <>
      <SettingsRow
        {...searchableSetting("purge-checkpoint-refs")}
        description={gt`Delete every hidden checkpoint ref T3 Code created in this project's repositories, from every thread.`}
        control={
          <Button
            variant="outline"
            size="sm"
            disabled={allowed.length === 0}
            onClick={() => setConfirming(true)}
          >
            <T>Purge…</T>
          </Button>
        }
      />
      <AlertDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirming(false);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>Purge checkpoint refs?</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>
                Existing turns in this project lose their diffs, and rewinding to them can no longer
                revert files. Your branches, commits and working files are not touched. This cannot
                be undone.
              </T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose disabled={busy} render={<Button variant="outline" disabled={busy} />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button variant="destructive" disabled={busy} onClick={() => void confirm()}>
              {busy && <Spinner size="sm" />}
              <T>Purge</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
