import type { OrphanedWork } from '../agents/crashRecovery.js';
import { resolve } from 'node:path';
import { defaultConfig, loadDeploymentConfig, type Config } from '../config/config.js';
import { watchConfigFile } from '../config/configWatch.js';
import { UPGRADE_EXIT_CODE } from '../selfUpdate/handoff.js';
import { buildSystem, type System } from '../system/system.js';
import { ClaudePluginCli } from '../plugin/desk.js';
import { resolveProjectSkills } from '../skills/projectSkills.js';
import { loadExtensions } from '../extensions/load.js';
import { EXTENSION_SLOTS } from '../extensions/slots.js';
import { browserPreflight } from '../validation/local/ffmpeg.js';
import { buildApp } from './app.js';
import { withDeadline } from '../primitives.js';
import { existsSync } from 'node:fs';
import { installRoot } from '../selfUpdate/buildStanding.js';
import { setupBootLine, setupSkillIn } from '../setup/skill.js';
import { adoptV1Database, pruneV1Backups, retireV1Database, V1_DB_PATH } from '../store/v1Database.js';

// → docs/spec/self-update.md#where-the-shutdown-handlers-are-registered

const HANDOFF_GRACE_MS = 250;

const V1_PRUNE_EVERY_MS = 86_400_000;

function adoptV1(config: Config): { config: Config; from: string | null } {
  if (config.dbPath !== defaultConfig().dbPath) return { config, from: null };
  const adopted = adoptV1Database({ from: V1_DB_PATH, to: config.dbPath });
  if (!adopted.copied) return { config, from: null };
  console.log(
    `[lubbdubb] carried v1's database over: ${adopted.from} copied to ${adopted.to}. Starting paused — ` +
      'settle any orphaned runs in the cockpit, then press Resume.',
  );
  return { config: { ...config, startPaused: true }, from: adopted.from };
}

function finishV1Handover(system: System, from: string | null): void {
  retireV1(system, from);
  pruneV1(system);
  setInterval(() => pruneV1(system), V1_PRUNE_EVERY_MS).unref();
}

function retireV1(system: System, from: string | null): void {
  if (from === null) return;
  try {
    const backup = retireV1Database(from, new Date());
    console.log(`[lubbdubb] v1's database moved to ${backup}; it is deleted in 7 days`);
  } catch (err) {
    system.errors.record({ source: 'boot', message: `Moving v1's database aside failed: ${(err as Error).message}` });
  }
}

function pruneV1(system: System): void {
  try {
    for (const path of pruneV1Backups(V1_DB_PATH, new Date()))
      console.log(`[lubbdubb] deleted v1's database backup ${path}`);
  } catch (err) {
    system.errors.record({
      source: 'boot',
      message: `Deleting v1's database backup failed: ${(err as Error).message}`,
    });
  }
}
const SHUTDOWN_CYCLE_DEADLINE_MS = 10_000;

async function drainCycle(system: System): Promise<void> {
  try {
    await withDeadline(
      system.harness.idle(),
      SHUTDOWN_CYCLE_DEADLINE_MS,
      `the cycle in flight had not finished ${SHUTDOWN_CYCLE_DEADLINE_MS / 1000}s into the shutdown; closing the store under it`,
    );
  } catch (err) {
    system.errors.record({ source: 'server', message: (err as Error).message });
  }
}

function clearVivarium(system: System): void {
  try {
    const reset = system.pets.resetOnce();
    if (reset)
      console.log(`[lubbdubb] vivarium cleared: ${reset.cleared} pet(s) released and the beats start again from zero`);
  } catch (err) {
    system.errors.record({ source: 'server', message: `Vivarium clearance failed: ${(err as Error).message}` });
  }
}

function announceCockpit(config: Config, cockpitUrl: string | null, tokenPath: string | null, mcpReady: boolean): void {
  console.log(`[lubbdubb] cockpit listening on ${config.host}:${config.port}`);
  if (cockpitUrl) {
    console.log(`[lubbdubb] open the cockpit: ${cockpitUrl}`);
    if (tokenPath) console.log(`[lubbdubb] token minted at ${tokenPath} (0600) — reused on the next start`);
  } else {
    console.log('[lubbdubb] cockpit auth is DISABLED — anyone who can reach this port can queue jobs');
  }
  console.log(`[lubbdubb] heartbeat=${config.heartbeatIntervalMs}ms cap=${config.maxConcurrentAgents}`);
  console.log(`[lubbdubb] agent tools: ${mcpReady ? 'on' : 'unavailable — sentinels only'}`);
}

function announceDesktop(system: System, config: Config, desktopReady: boolean): void {
  if (desktopReady) {
    console.log(`[lubbdubb] desktop validation channel on — the LubbDubb Claude Code plugin connects to it`);
    console.log(`[lubbdubb] credential at ${system.desktop.credentialPath()} (0600), reminted every start`);
  } else {
    console.log(
      `[lubbdubb] desktop validation channel unavailable — nothing is listening on ${config.validation.desktopSocketPath}; see the error log`,
    );
  }
}

function publishPlugin(system: System, config: Config, apiUrl: string): void {
  const bundle = system.plugin.publish({ url: apiUrl, tokenFile: resolve(process.cwd(), config.auth.tokenFile) });
  if (!bundle) return;
  console.log(`[lubbdubb] Claude Code plugin ${bundle.version} at ${bundle.marketplaceDir}`);
  void system.plugin.refresh().then((result) => {
    if (result === null) return;
    console.log(
      result.ok
        ? `[lubbdubb] updated the installed Claude Code plugin to ${bundle.version} — sessions pick it up on restart`
        : `[lubbdubb] could not update the installed Claude Code plugin — see the error log, or update it from the cockpit's MCP tab`,
    );
  });
}

function settleRecovery(system: System, crashed: OrphanedWork[]): void {
  const upgrade = system.recovery.settleUpgrade();
  system.updates.clearIntent();
  for (const item of upgrade.restored)
    console.log(`[lubbdubb] restored ${item.taskId} (${item.agentId}) after the upgrade — ${item.title}`);
  const held = upgrade.restored.length > 0 ? upgrade.left : crashed;

  if (held.length > 0) {
    console.log(
      `[lubbdubb] ${held.length} piece(s) of work did not survive the last run — the pulse is HELD until ` +
        'you restore, requeue or remove each of them in the cockpit',
    );
    for (const c of held)
      console.log(
        `[lubbdubb]   ${c.taskId}${c.agentId ? ` (${c.agentId})` : ' — no agent ever started'} — ${c.title}` +
          `${c.originRef ? ` (${c.originRef})` : ''}`,
      );
  }
}

function resumeLocalRun(system: System): void {
  const interrupted = system.localRun.resumeInterrupted();
  if (interrupted.outcome === 'resumed')
    console.log(
      `[lubbdubb] bringing the local run of ${interrupted.run.originRef} back up at ${interrupted.run.ref} — ` +
        'watch the running-locally panel',
    );
  else if (interrupted.outcome === 'settled')
    console.log(
      `[lubbdubb] the local run of ${interrupted.run.originRef} did not survive: ${interrupted.reason} — ` +
        'what it left running is being taken down',
    );
  else void system.localRun.stop('the harness restarted and found a stack in the local-run checkout that no run owns');
}

function announceExtensions(system: System): void {
  for (const name of system.extensions.names()) console.log(`[lubbdubb] extension "${name}" loaded`);
}

function stopDesks(system: System): void {
  system.harness.stop();
  system.localCycles.stop();
  system.supervisor.desk.stop();
  system.priorities?.stop();
  system.standup?.stop();
  system.signals?.stop();
  system.inboxSorter?.stop();
  system.inboxMatcher?.stop();
  if (system.teams !== null && !('off' in system.teams)) system.teams.stop();
  system.runtimeHealth.stop();
}

function startWatching(system: System): void {
  announceExtensions(system);
  system.store.tasks.listTasks();
  system.runtimeHealth.start();
}

async function bootSystem(config: Config): Promise<System> {
  const extensions = await loadExtensions({ paths: config.extensions, book: EXTENSION_SLOTS });
  const cli = new ClaudePluginCli(config.claudeCommand);
  const projectSkills = await resolveProjectSkills(config.repoRoot, config.skillPlugin, cli);
  return buildSystem(config, { extensions, projectSkills });
}

async function main(): Promise<void> {
  const { config, from: v1From } = adoptV1(loadDeploymentConfig());
  const system = await bootSystem(config);
  finishV1Handover(system, v1From);
  process.on('uncaughtException', (err) => {
    try {
      if (system.extensions.contain(err)) return;
    } catch (containing) {
      console.error('[lubbdubb] containing an extension fault failed:', containing);
    }
    console.error('[lubbdubb] fatal:', err);
    process.exit(1);
  });
  startWatching(system);

  clearVivarium(system);

  const ffmpeg = browserPreflight(config.localValidation.browser);
  if (ffmpeg !== null) system.errors.record({ source: 'boot', message: ffmpeg });
  void system.lessonParent.resolve();

  const mcpReady = await system.mcp.listen();

  const desktopReady = await system.desktop.listen();

  await system.supervisor.channel.listen();

  const crashed = system.recovery.detect();

  const { app, hub, cockpitUrl, tokenPath, apiUrl } = await buildApp(system);
  await app.listen({ port: config.port, host: config.host });
  announceCockpit(config, cockpitUrl, tokenPath, mcpReady);
  const setupLine = setupBootLine(existsSync(system.configFile), setupSkillIn(installRoot()));
  if (setupLine !== null) console.log(setupLine);
  announceDesktop(system, config, desktopReady);
  publishPlugin(system, config, apiUrl);

  const stopConfigWatch = watchConfigFile({
    filePath: system.configFile,
    liveConfig: system.liveConfig,
    errors: system.errors,
    reload: () => loadDeploymentConfig(),
    onChanged: () => hub.broadcast({ type: 'config:changed' }),
  });

  const stopProjectConfigWatch = watchConfigFile({
    filePath: system.projectConfigFile,
    liveConfig: system.liveConfig,
    errors: system.errors,
    reload: () => loadDeploymentConfig(),
    onChanged: () => hub.broadcast({ type: 'config:changed' }),
  });

  const shutdown = (exitCode: number) => async (): Promise<void> => {
    console.log(
      exitCode === UPGRADE_EXIT_CODE ? '\n[lubbdubb] going down for an upgrade...' : '\n[lubbdubb] shutting down...',
    );
    stopDesks(system);
    stopConfigWatch();
    stopProjectConfigWatch();
    system.agents.interruptAll();
    system.localRunWatch.stop();
    system.localQueue.stopWatching();
    system.localRun.stopFast('the harness shut down');
    await system.mcp.close();
    await system.desktop.close();
    await system.supervisor.channel.close();
    await app.close();
    await drainCycle(system);
    system.store.close();
    process.exit(exitCode);
  };
  process.on('SIGINT', shutdown(0));
  process.on('SIGTERM', shutdown(0));
  process.on('SIGHUP', shutdown(0));
  process.on('SIGBREAK', shutdown(0));
  system.updates.onHandoff = () => {
    setTimeout(() => void shutdown(UPGRADE_EXIT_CODE)(), HANDOFF_GRACE_MS);
  };

  const pausedBack = system.updates.restorePause();
  if (pausedBack !== null && pausedBack)
    console.log('[lubbdubb] dispatch is still paused after the upgrade — it was paused before it');

  settleRecovery(system, crashed);
  resumeLocalRun(system);
  system.localRunWatch.start();
  system.localQueue.startWatching();

  system.harness.start();
  await system.harness.runCycle('boot');
}

main().catch((err) => {
  console.error('[lubbdubb] fatal:', err);
  process.exit(1);
});
