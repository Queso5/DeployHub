import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { AppSettings, DeployConfig, ProjectEnvironment, SavedProject } from '@shared/types'
import {
  newProjectShell,
  effectiveProjectName,
  normalizeEmailList,
  createProjectEnvironment,
  ensureProjectEnvironments
} from '@shared/types'
import { systemPathChoice, describeSelection, nodeVersionLabel } from '@shared/nodeLabels'
import { ProjectDeployCard } from './components/ProjectDeployCard'
import { DetailEmpty, DetailPane, ListPane, ListRow, SplitView } from './components/SplitView'
import { LIST_PANE_MAX, LIST_PANE_MIN } from './components/ManualResizeCol'
import { ProjectSettingsDetail, projectListTitle, type ProjectDraft } from './components/ProjectSettingsCard'
import { ConfigWizardModal } from './components/ConfigWizardModal'
import { ConfirmDeployModal } from './components/ConfirmDeployModal'
import { ChooseDeployEnvironmentModal } from './components/ChooseDeployEnvironmentModal'
import { EnvironmentSetupModal, type EnvironmentSetupResult } from './components/EnvironmentSetupModal'
import { ConfigureDeployEmailsModal } from './components/ConfigureDeployEmailsModal'
import { SettingsPage } from './components/SettingsPage'
import { DeployHistoryPage } from './components/DeployHistoryPage'
import { Icon } from './components/Icon'
import { Spinner } from './components/Spinner'
import { OutputPane } from './components/OutputPane'
import { SidebarNav, type AppPage } from './components/SidebarNav'
import { logStore } from './logStore'
import { clearBranchCache } from './branchCache'
import { loadStoredLayout, saveStoredLayout } from './layoutStorage'
import { EXIT_DUR_FAST_MS, useDelayedUnmount } from './useDelayedUnmount'
import type { UpdateStateEvent } from '@shared/updateIpc'
import { UpdateAvailableModal } from './components/UpdateAvailableModal'

type Page = AppPage

const OUTPUT_MIN = 88
const OUTPUT_MAX = 520

const initialLayout = loadStoredLayout(LIST_PANE_MIN, LIST_PANE_MAX, OUTPUT_MIN, OUTPUT_MAX)

export default function App() {
  const [page, setPage] = useState<Page>('deploy')
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [drafts, setDrafts] = useState<ProjectDraft[]>([])
  const [searchDeploy, setSearchDeploy] = useState('')
  const [searchSettings, setSearchSettings] = useState('')
  const [searchHistory, setSearchHistory] = useState('')
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [deployBusy, setDeployBusy] = useState(false)
  const [deployingProjectId, setDeployingProjectId] = useState<string | null>(null)
  const [loggingProjectId, setLoggingProjectId] = useState<string | null>(null)
  const deployBusyRef = useRef(deployBusy)
  const deployingProjectIdRef = useRef<string | null>(null)
  const deployRunTokenRef = useRef(0)
  const [logsBusy, setLogsBusy] = useState(false)
  const logsBusyRef = useRef(logsBusy)
  const [outputExpanded, setOutputExpanded] = useState(!initialLayout.outputCollapsed)
  const [outputHeight, setOutputHeight] = useState(initialLayout.outputHeight)
  const [listWidth, setListWidth] = useState(initialLayout.sidebarWidth)
  const outputPaneId = useId()
  const appRootRef = useRef<HTMLDivElement>(null)

  const [confirmDeploy, setConfirmDeploy] = useState<{
    project: SavedProject
    config: DeployConfig
    branch: string
    dirty: boolean
    environmentId: string
    environmentName: string
  } | null>(null)

  const [chooseDeployEnv, setChooseDeployEnv] = useState<{
    project: SavedProject
    branch: string
  } | null>(null)

  // Track selected environment per project (outside of drafts so Deploy page also uses it)
  const [selectedEnvIds, setSelectedEnvIds] = useState<Record<string, string>>({})

  const [envSetup, setEnvSetup] = useState<{
    projectId: string
    mode: 'first' | 'add'
  } | null>(null)

  const [wizard, setWizard] = useState<{
    project: SavedProject
    projectPath: string
    folders: string[]
    suggestions: Record<string, boolean>
    kind: 'bootstrap' | 'env'
    envName?: string
    configRelPath?: string
  } | null>(null)

  const bootstrapGeneratedJsonRef = useRef<string | null>(null)
  const lastBootstrapPathByProjectRef = useRef<Record<string, string>>({})
  const envSetupRef = useRef(envSetup)
  envSetupRef.current = envSetup
  const [envSetupPendingFolderConfig, setEnvSetupPendingFolderConfig] = useState(false)

  const [configureEmailsProjectId, setConfigureEmailsProjectId] = useState<string | null>(null)

  const [nodeLabels, setNodeLabels] = useState<string[]>(['System PATH (default)'])
  const [nodeKeys, setNodeKeys] = useState<string[]>([systemPathChoice])
  const [nodePathVersion, setNodePathVersion] = useState<string | null>(null)
  const [layoutResizing, setLayoutResizing] = useState(false)
  const [updateUi, setUpdateUi] = useState<UpdateStateEvent | null>(null)
  const [updateDismissed, setUpdateDismissed] = useState(false)

  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const draftsRef = useRef(drafts)
  draftsRef.current = drafts

  const envConventionLoggedRef = useRef(false)

  const deployCardProjectRef = useRef<SavedProject | null>(null)

  useEffect(() => {
    deployBusyRef.current = deployBusy
  }, [deployBusy])

  useEffect(() => {
    deployingProjectIdRef.current = deployingProjectId
  }, [deployingProjectId])

  useEffect(() => {
    logsBusyRef.current = logsBusy
  }, [logsBusy])

  const prevDeployProjectRef = useRef<string | null>(null)
  useEffect(() => {
    if (page !== 'deploy' || selectedId == null) return
    if (deployBusy || logsBusy) return
    if (prevDeployProjectRef.current === selectedId) return
    prevDeployProjectRef.current = selectedId
    logStore.clear()
  }, [page, selectedId, deployBusy, logsBusy])

  const appendLog = useCallback((line: string) => {
    logStore.append(line)
    if (line.includes('— logs stopped —')) {
      logsBusyRef.current = false
      setLogsBusy(false)
      setLoggingProjectId(null)
      return
    }
  }, [])

  useEffect(() => {
    const unsub = window.deployHub.deploy.onLog((ev) => appendLog(ev.line))
    return unsub
  }, [appendLog])

  useEffect(() => {
    return window.deployHub.update.onState((ev) => {
      setUpdateUi(ev)
      if (ev.phase === 'available' || ev.phase === 'downloading' || ev.phase === 'ready') {
        setUpdateDismissed(false)
      }
    })
  }, [])

  const updateModalState = useMemo(() => {
    if (!updateUi) return null
    if (updateUi.phase === 'available' && updateDismissed) return null
    if (
      updateUi.phase !== 'available' &&
      updateUi.phase !== 'downloading' &&
      updateUi.phase !== 'ready' &&
      updateUi.phase !== 'error'
    ) {
      return null
    }
    if (updateUi.phase === 'ready' && updateDismissed) return null
    if (updateUi.phase === 'error' && updateDismissed) return null
    return updateUi
  }, [updateUi, updateDismissed])

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') logStore.flushNow()
    }
    const onPageHide = () => logStore.flushNow()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
    }
  }, [])

  const load = useCallback(async () => {
    const [s, nodeList] = await Promise.all([
      window.deployHub.settings.load(),
      window.deployHub.node.listVersions()
    ])
    const projects = s.projects.map(ensureProjectEnvironments)
    const envsPatched = projects.some((p, i) => p !== s.projects[i])
    const nextSettings = envsPatched ? { ...s, projects } : s
    if (envsPatched) {
      await window.deployHub.settings.save(nextSettings)
    }
    setSelectedEnvIds((prev) => {
      const out = { ...prev }
      for (const p of nextSettings.projects) {
        const first = p.environments?.[0]?.id
        if (first && !out[p.id]) out[p.id] = first
      }
      return out
    })
    setSettings(nextSettings)
    if (!envConventionLoggedRef.current) {
      envConventionLoggedRef.current = true
      appendLog(
        'New environments use {name}-deploy.config.json in the project folder. Use Import to link existing configs.'
      )
    }
    setDrafts((prevDrafts) =>
      nextSettings.projects.map((p) => ({
        ...p,
        passphraseInput: '',
        environments: p.environments,
        selectedEnvironmentId:
          prevDrafts.find((d) => d.id === p.id)?.selectedEnvironmentId ?? p.environments?.[0]?.id
      }))
    )
    setSelectedId((prev) => {
      if (prev && nextSettings.projects.some((p) => p.id === prev)) return prev
      return nextSettings.projects[0]?.id ?? null
    })
    const keys = [systemPathChoice, ...nodeList.versions]
    const labels = keys.map((k) => nodeVersionLabel(k, nodeList.pathVersion))
    setNodeKeys(keys)
    setNodeLabels(labels)
    setNodePathVersion(nodeList.pathVersion)
  }, [appendLog])

  useEffect(() => {
    load()
  }, [load])

  const persist = async (next: AppSettings) => {
    await window.deployHub.settings.save(next)
    setSettings(next)
  }

  const selectListId = useCallback((id: string) => {
    if (deployBusyRef.current) return
    setSelectedId((prev) => {
      if (
        prev !== id &&
        page === 'deploy' &&
        !deployBusyRef.current &&
        !logsBusyRef.current
      ) {
        logStore.clear()
        prevDeployProjectRef.current = id
      }
      return id
    })
  }, [page])

  const commitSidebarWidth = useCallback((w: number) => saveStoredLayout({ sidebarWidth: w }), [])

  const changeDraft = useCallback((next: ProjectDraft) => {
    setDrafts((prev) => {
      const index = prev.findIndex((d) => d.id === next.id)
      if (index < 0) return prev
      const copy = [...prev]
      copy[index] = next
      return copy
    })
  }, [])

  const openWizardForEnv = useCallback(
    async (project: SavedProject, env: ProjectEnvironment, force = false) => {
      const dir = project.projectPath.trim()
      if (!dir) return
      if (!force) {
        const st = await window.deployHub.deploy.configStatus(dir, env.configRelPath)
        if (st.ok) {
          appendLog(`[${effectiveProjectName(project)}] ${env.configRelPath} OK — ${st.summary}`)
          return
        }
        appendLog(`[${effectiveProjectName(project)}] No ${env.configRelPath} — analyzing subfolders…`)
      } else {
        appendLog(
          `[${effectiveProjectName(project)}] Choose folders for ${env.configRelPath} (${env.name})…`
        )
      }
      const { folders, suggestions } = await window.deployHub.config.analyzeFolders(dir)
      if (!folders.length) {
        appendLog(
          `[${effectiveProjectName(project)}] No subfolders found. Download deploy.config template and edit manually.`
        )
        return
      }
      for (const f of folders) {
        const role = suggestions[f] ? 'Frontend (suggested)' : 'Backend (suggested)'
        appendLog(`  • ${f} — ${role}`)
      }
      setWizard({
        project,
        kind: 'env',
        envName: env.name,
        projectPath: dir,
        configRelPath: env.configRelPath,
        folders,
        suggestions
      })
    },
    [appendLog]
  )

  const openProjectFolderBootstrap = useCallback(
    async (project: SavedProject) => {
      const dir = project.projectPath.trim()
      if (!dir) return
      appendLog(`[${effectiveProjectName(project)}] Select which subfolders to deploy…`)
      const { folders, suggestions } = await window.deployHub.config.analyzeFolders(dir)
      if (!folders.length) {
        appendLog(
          `[${effectiveProjectName(project)}] No subfolders found. Set up environment and add deploy.config manually.`
        )
        setEnvSetup({ projectId: project.id, mode: 'first' })
        return
      }
      for (const f of folders) {
        const role = suggestions[f] ? 'Frontend (suggested)' : 'Backend (suggested)'
        appendLog(`  • ${f} — ${role}`)
      }
      setWizard({
        project,
        kind: 'bootstrap',
        projectPath: dir,
        folders,
        suggestions
      })
    },
    [appendLog]
  )

  const onProjectFolderPicked = useCallback(
    (draft: ProjectDraft, folderPath: string) => {
      const envs = draft.environments ?? []
      if (envs.length > 0) return
      const dir = folderPath.trim()
      if (!dir) return
      if (wizardRef.current) return
      lastBootstrapPathByProjectRef.current[draft.id] = dir
      const project: SavedProject = {
        id: draft.id,
        displayName: draft.displayName.trim() || dir.split(/[/\\]/).pop() || '',
        projectPath: dir,
        keyPath: draft.keyPath.trim(),
        sshKeyId: draft.sshKeyId ?? null,
        defaultUser: '',
        protectedPassphrase: draft.protectedPassphrase,
        environments: envs,
        buildNodeVersion: draft.buildNodeVersion ?? null,
        deployNotifyEmails: draft.deployNotifyEmails
      }
      void openProjectFolderBootstrap(project)
    },
    [openProjectFolderBootstrap]
  )

  const finishProjectBootstrap = useCallback((generatedJson: string | null) => {
    const w = wizardRef.current
    if (!w || w.kind !== 'bootstrap') return
    bootstrapGeneratedJsonRef.current = generatedJson
    setEnvSetupPendingFolderConfig(Boolean(generatedJson))
    setWizard(null)
    setEnvSetup({ projectId: w.project.id, mode: 'first' })
  }, [])

  const saveDraft = useCallback(async (draft: ProjectDraft, index: number) => {
    const s = settingsRef.current
    if (!s) return
    const projects = [...s.projects]
    const prev = projects[index]
    const base: SavedProject = {
      id: draft.id,
      displayName: draft.displayName.trim(),
      projectPath: draft.projectPath.trim(),
      keyPath: draft.keyPath.trim(),
      sshKeyId: draft.sshKeyId ?? null,
      defaultUser: '',
      protectedPassphrase: draft.passphraseInput ? draft.passphraseInput : '***',
      buildNodeVersion: prev?.buildNodeVersion ?? null,
      deployNotifyEmails: prev?.deployNotifyEmails,
      environments: draft.environments !== undefined ? draft.environments : prev?.environments
    }
    const updated = base.environments !== undefined ? base : ensureProjectEnvironments(base)
    if (index >= 0 && index < projects.length) projects[index] = updated
    else projects.push(updated)

    const next: AppSettings = { ...s, projects }
    await persist(next)

    setDrafts((prev) => {
      const nextDrafts = [...prev]
      nextDrafts[index] = { ...updated, passphraseInput: '' }
      return nextDrafts
    })

    appendLog(`[${effectiveProjectName(updated)}] Project settings saved.`)
    const dir = updated.projectPath.trim()
    if (!updated.environments?.length && dir) {
      if (lastBootstrapPathByProjectRef.current[updated.id] !== dir) {
        lastBootstrapPathByProjectRef.current[updated.id] = dir
        void openProjectFolderBootstrap(updated)
      }
    }
    await load()
  }, [appendLog, load, openProjectFolderBootstrap])

  const onSaveDeployEmailSettings = useCallback(
    async (projectId: string, emails: string[]) => {
      const s = settingsRef.current
      if (!s) return
      const normalized = normalizeEmailList(emails)
      const projects = s.projects.map((p) =>
        p.id === projectId ? { ...p, deployNotifyEmails: normalized.length ? normalized : undefined } : p
      )
      const next: AppSettings = { ...s, projects }
      await persist(next)
      const name = effectiveProjectName(projects.find((p) => p.id === projectId)!)
      appendLog(`[${name}] Notification recipients saved.`)
      setConfigureEmailsProjectId(null)
    },
    [appendLog, persist]
  )

  const onProjectNodeChange = useCallback(
    async (projectId: string, versionKey: string) => {
      if (!settings) return
      const ver = versionKey.trim() || null
      const projects = settings.projects.map((p) =>
        p.id === projectId ? { ...p, buildNodeVersion: ver } : p
      )
      const next: AppSettings = { ...settings, projects }
      await persist(next)
      const name = effectiveProjectName(projects.find((p) => p.id === projectId) ?? projects[0]!)
      appendLog(
        `[${name}] Node.js for frontend builds: ${describeSelection(ver, nodePathVersion)}`
      )
    },
    [settings, persist, appendLog, nodePathVersion]
  )

  const environmentsForProject = useCallback((projectId: string): ProjectEnvironment[] => {
    const draft = draftsRef.current.find((d) => d.id === projectId)
    if (draft?.environments !== undefined) return draft.environments
    const project = settingsRef.current?.projects.find((p) => p.id === projectId)
    if (!project) return []
    if (project.environments !== undefined) return project.environments
    return ensureProjectEnvironments(project).environments ?? []
  }, [])

  const resolveActiveEnvironmentId = useCallback(
    (projectId: string): string => {
      const envs = environmentsForProject(projectId)
      const selected = selectedEnvIds[projectId]
      if (selected && envs.some((e) => e.id === selected)) return selected
      const draftSel = draftsRef.current.find((d) => d.id === projectId)?.selectedEnvironmentId
      if (draftSel && envs.some((e) => e.id === draftSel)) return draftSel
      return envs[0]?.id ?? ''
    },
    [environmentsForProject, selectedEnvIds]
  )

  const persistProjectEnvironments = useCallback(
    async (projectId: string, environments: ProjectEnvironment[]) => {
      const s = settingsRef.current
      if (!s) return
      const projects = s.projects.map((p) =>
        p.id === projectId ? { ...p, environments } : ensureProjectEnvironments(p)
      )
      await persist({ ...s, projects })
    },
    [persist]
  )

  // ── Environment tab handlers ────────────────────────────────
  const onAddEnvironment = useCallback(
    (projectId: string) => {
      const envs = environmentsForProject(projectId)
      const project = settingsRef.current?.projects.find((p) => p.id === projectId)
      if (!envs.length && project?.projectPath.trim()) {
        void openProjectFolderBootstrap(project)
        return
      }
      setEnvSetup({ projectId, mode: 'add' })
    },
    [environmentsForProject, openProjectFolderBootstrap]
  )

  const completeEnvSetup = useCallback(
    async (projectId: string, result: EnvironmentSetupResult) => {
      setEnvSetup(null)
      const project = settingsRef.current?.projects.find((p) => p.id === projectId)
      if (!project) return
      const current = environmentsForProject(projectId)
      const env = createProjectEnvironment(result.name, result.configRelPath, result.defaultUser)
      const environments = [...current, env]
      await persistProjectEnvironments(projectId, environments)
      setSelectedEnvIds((prev) => ({ ...prev, [projectId]: env.id }))
      setDrafts((prev) =>
        prev.map((d) =>
          d.id === projectId ? { ...d, environments, selectedEnvironmentId: env.id } : d
        )
      )
      appendLog(`[${effectiveProjectName(project)}] Environment "${env.name}" added.`)

      const draft = draftsRef.current.find((d) => d.id === projectId)
      const path = draft?.projectPath.trim() || project.projectPath.trim()

      if (result.flow === 'import' && result.importSourceFilePath && path) {
        const copied = await window.deployHub.env.importConfigFromFile(
          path,
          result.importSourceFilePath,
          result.configRelPath
        )
        if (!copied.ok) {
          appendLog(
            `[${effectiveProjectName(project)}] Could not copy config into project: ${copied.error}`
          )
        }
      }

      const pendingJson = bootstrapGeneratedJsonRef.current
      bootstrapGeneratedJsonRef.current = null
      setEnvSetupPendingFolderConfig(false)

      if (result.flow === 'create' && pendingJson && path && !result.copyFromRelPath) {
        const write = await window.deployHub.env.writeConfig(path, result.configRelPath, pendingJson)
        if (!write.ok) {
          appendLog(`[${effectiveProjectName(project)}] Could not write deploy config: ${write.error}`)
        } else {
          appendLog(`[${effectiveProjectName(project)}] Wrote ${result.configRelPath} from folder selection.`)
        }
      } else if (result.flow === 'create' && result.copyFromRelPath && path) {
        const copied = await window.deployHub.env.copyConfig(
          path,
          result.copyFromRelPath,
          result.configRelPath
        )
        if (!copied.ok) {
          appendLog(
            `[${effectiveProjectName(project)}] Could not copy config for new environment: ${copied.error}`
          )
        }
      }

      const nextProject = { ...project, environments }
      const isFirstEnv = current.length === 0
      if (result.flow === 'create' && result.openWizard && !isFirstEnv) {
        await openWizardForEnv(nextProject, env, true)
      } else if (result.flow === 'import') {
        appendLog(
          `[${effectiveProjectName(project)}] Config linked at ${result.configRelPath}. Edit the JSON in the project folder to change deploy targets.`
        )
      }
    },
    [appendLog, environmentsForProject, openWizardForEnv, persistProjectEnvironments]
  )

  const onRenameEnvironment = useCallback(
    async (projectId: string, envId: string, name: string) => {
      const environments = environmentsForProject(projectId).map((e) =>
        e.id === envId ? { ...e, name } : e
      )
      await persistProjectEnvironments(projectId, environments)
      setDrafts((prev) =>
        prev.map((d) =>
          d.id !== projectId
            ? d
            : { ...d, environments }
        )
      )
    },
    [environmentsForProject, persistProjectEnvironments]
  )

  const onRemoveEnvironment = useCallback(
    async (projectId: string, envId: string) => {
      const envs = environmentsForProject(projectId)
      if (envs.length <= 1) return
      const env = envs.find((e) => e.id === envId)
      if (!confirm(`Remove environment "${env?.name ?? envId}"?`)) return
      const remaining = envs.filter((e) => e.id !== envId)
      await persistProjectEnvironments(projectId, remaining)
      setSelectedEnvIds((prev) => ({
        ...prev,
        [projectId]: prev[projectId] === envId ? remaining[0]?.id : prev[projectId]
      }))
      setDrafts((prev) =>
        prev.map((d) =>
          d.id !== projectId
            ? d
            : {
                ...d,
                environments: remaining,
                selectedEnvironmentId:
                  d.selectedEnvironmentId === envId ? remaining[0]?.id : d.selectedEnvironmentId
              }
        )
      )
    },
    [environmentsForProject, persistProjectEnvironments]
  )

  const onChangeEnvUser = useCallback(
    (projectId: string, envId: string, user: string) => {
      setDrafts((prev) =>
        prev.map((d) =>
          d.id !== projectId
            ? d
            : {
                ...d,
                environments: (d.environments ?? []).map((e) =>
                  e.id === envId ? { ...e, defaultUser: user } : e
                )
              }
        )
      )
    },
    []
  )
  // ── end environment handlers ─────────────────────────────────

  const beginDeployUi = useCallback((projectId: string) => {
    const token = ++deployRunTokenRef.current
    deployBusyRef.current = true
    deployingProjectIdRef.current = projectId
    setDeployBusy(true)
    setDeployingProjectId(projectId)
    return token
  }, [])

  const runDeploy = async (
    project: SavedProject,
    config: DeployConfig,
    branch: string,
    environmentId: string,
    runToken?: number
  ) => {
    const token = runToken ?? beginDeployUi(project.id)
    try {
      const pass = await window.deployHub.safe.decrypt(project.protectedPassphrase)
      const result = await window.deployHub.deploy.run(project, config, branch, pass, environmentId)
      if (deployRunTokenRef.current !== token) return
      setHistoryRefreshKey((k) => k + 1)
      if (result?.ok) {
        clearBranchCache(project.projectPath)
        logsBusyRef.current = true
        setLogsBusy(true)
        setLoggingProjectId(project.id)
      }
    } finally {
      if (deployRunTokenRef.current !== token) return
      logStore.flushNow()
      deployBusyRef.current = false
      deployingProjectIdRef.current = null
      setDeployBusy(false)
      setDeployingProjectId(null)
    }
  }

  const requestDeploy = async (project: SavedProject, config: DeployConfig, branch: string, environmentId: string) => {
    const dirty = await window.deployHub.git.dirty(project.projectPath)
    const env = project.environments?.find((e) => e.id === environmentId)
    setConfirmDeploy({ project, config, branch, dirty, environmentId, environmentName: env?.name ?? '' })
  }

  const requestDeployRef = useRef(requestDeploy)
  requestDeployRef.current = requestDeploy

  const runDeployRef = useRef(runDeploy)
  runDeployRef.current = runDeploy

  const wizardRef = useRef(wizard)
  wizardRef.current = wizard

  const confirmDeployOpen = confirmDeploy !== null
  const { mounted: confirmMounted, closing: confirmClosing } = useDelayedUnmount(confirmDeployOpen, EXIT_DUR_FAST_MS)
  const confirmDeployPayloadRef = useRef(confirmDeploy)
  if (confirmDeploy) confirmDeployPayloadRef.current = confirmDeploy

  const chooseDeployEnvOpen = chooseDeployEnv !== null
  const { mounted: chooseDeployEnvMounted, closing: chooseDeployEnvClosing } = useDelayedUnmount(
    chooseDeployEnvOpen,
    EXIT_DUR_FAST_MS
  )
  const chooseDeployEnvPayloadRef = useRef(chooseDeployEnv)
  if (chooseDeployEnv) chooseDeployEnvPayloadRef.current = chooseDeployEnv

  const envSetupOpen = envSetup !== null
  const { mounted: envSetupMounted, closing: envSetupClosing } = useDelayedUnmount(
    envSetupOpen,
    EXIT_DUR_FAST_MS
  )
  const envSetupPayloadRef = useRef(envSetup)
  if (envSetup) envSetupPayloadRef.current = envSetup

  const wizardOpen = wizard !== null
  const { mounted: wizardMounted, closing: wizardClosing } = useDelayedUnmount(wizardOpen, EXIT_DUR_FAST_MS)
  const wizardPayloadRef = useRef(wizard)
  if (wizard) wizardPayloadRef.current = wizard

  const configureEmailsOpen = configureEmailsProjectId !== null
  const { mounted: configureEmailsMounted, closing: configureEmailsClosing } = useDelayedUnmount(
    configureEmailsOpen,
    EXIT_DUR_FAST_MS
  )
  const configureEmailsProject =
    configureEmailsProjectId && settings
      ? settings.projects.find((p) => p.id === configureEmailsProjectId) ?? null
      : null

  const downloadTemplate = async () => {
    try {
      const json = await window.deployHub.config.template()
      const path = await window.deployHub.dialog.saveJson('deploy.config.example.json', json)
      if (path) appendLog(`Saved deploy.config template to ${path}`)
    } catch (ex) {
      appendLog('✖ ' + (ex as Error).message)
    }
  }

  const addProject = async () => {
    if (!settings) return
    const p = newProjectShell()
    const next = { ...settings, projects: [...settings.projects, p] }
    await persist(next)
    setDrafts([...drafts, { ...p, passphraseInput: '', environments: [], selectedEnvironmentId: undefined }])
    setSelectedId(p.id)
    setPage('projects')
  }

  const saveSelectedDraft = useCallback(() => {
    if (!selectedId) return
    setDrafts((prev) => {
      const index = prev.findIndex((d) => d.id === selectedId)
      if (index < 0) return prev
      void saveDraft(prev[index], index)
      return prev
    })
  }, [selectedId, saveDraft])

  const removeDraft = async (d: ProjectDraft) => {
    if (!settings) return
    if (!confirm(`Remove "${effectiveProjectName(d)}" from DeployHub?`)) return
    const projects = settings.projects.filter((x) => x.id !== d.id)
    await persist({ ...settings, projects })
    const nextDrafts = drafts.filter((x) => x.id !== d.id)
    setDrafts(nextDrafts)
    setSelectedId(nextDrafts[0]?.id ?? null)
  }

  const filteredDeployProjects = useMemo(() => {
    if (!settings) return []
    const query = searchDeploy.trim().toLowerCase()
    return settings.projects.filter((p) => {
      const name = effectiveProjectName(p)
      const hay = `${name} ${p.projectPath}`.toLowerCase()
      return !query || hay.includes(query)
    })
  }, [settings, searchDeploy])

  const deployListOptionIds = useMemo(
    () => filteredDeployProjects.map((p) => p.id),
    [filteredDeployProjects]
  )

  const selectedDeployProject = useMemo(() => {
    if (!settings || selectedId == null) return null
    return settings.projects.find((p) => p.id === selectedId) ?? null
  }, [settings, selectedId])

  const detailDeployProject = useMemo(() => {
    if (!settings) return null
    if (deployingProjectId) {
      return settings.projects.find((p) => p.id === deployingProjectId) ?? selectedDeployProject
    }
    return selectedDeployProject
  }, [settings, deployingProjectId, selectedDeployProject])

  deployCardProjectRef.current = page === 'deploy' ? detailDeployProject : null

  const filteredSettingsDrafts = useMemo(() => {
    const query = searchSettings.trim().toLowerCase()
    return drafts.filter((d) => {
      const hay = `${projectListTitle(d)} ${d.projectPath}`.toLowerCase()
      return !query || hay.includes(query)
    })
  }, [drafts, searchSettings])

  const settingsListOptionIds = useMemo(
    () => filteredSettingsDrafts.map((d) => d.id),
    [filteredSettingsDrafts]
  )

  const selectedSettingsDraft = useMemo(() => {
    if (selectedId == null) return null
    return drafts.find((d) => d.id === selectedId) ?? null
  }, [drafts, selectedId])

  const liveLogsProjectName = useMemo(() => {
    if (!settings || loggingProjectId == null) return null
    const project = settings.projects.find((p) => p.id === loggingProjectId)
    return project ? effectiveProjectName(project) : null
  }, [settings, loggingProjectId])

  const onDeployCardRequest = useCallback((config: DeployConfig, branch: string, environmentId: string) => {
    const project = deployCardProjectRef.current
    if (!project) return
    const envs = ensureProjectEnvironments(project).environments ?? []
    if (envs.length > 1) {
      const branchFromCard = branch
      setChooseDeployEnv({ project, branch: branchFromCard })
      return
    }
    void requestDeployRef.current(project, config, branch, environmentId || envs[0]?.id || '')
  }, [])

  const closeChooseDeployEnv = useCallback(() => setChooseDeployEnv(null), [])

  const continueDeployFromEnvChoice = useCallback(
    async (environmentId: string) => {
      const pending = chooseDeployEnvPayloadRef.current
      if (!pending) return
      const { project, branch } = pending
      setChooseDeployEnv(null)
      setSelectedEnvIds((prev) => ({ ...prev, [project.id]: environmentId }))
      const env = ensureProjectEnvironments(project).environments?.find((e) => e.id === environmentId)
      if (!env) {
        appendLog('✖ Selected environment was not found. Try again.')
        return
      }
      try {
        const st = await window.deployHub.deploy.configStatus(project.projectPath, env.configRelPath)
        if (!st.ok || !st.config) {
          appendLog(`✖ [${env.name}] ${st.error ?? 'No deploy.config.json for this environment.'}`)
          return
        }
        await requestDeployRef.current(project, st.config, branch, environmentId)
      } catch (ex) {
        appendLog(`✖ ${(ex as Error).message}`)
      }
    },
    [appendLog]
  )

  const onDeployCardLogs = useCallback(async (config: DeployConfig) => {
    const project = deployCardProjectRef.current
    if (!project) return
    const wasAlreadyStreaming = logsBusyRef.current
    if (!wasAlreadyStreaming) {
      logsBusyRef.current = true
      setLogsBusy(true)
      setLoggingProjectId(project.id)
    }
    try {
      const pass = await window.deployHub.safe.decrypt(project.protectedPassphrase)
      const envId = selectedEnvIds[project.id] ?? project.environments?.[0]?.id ?? ''
      const result = await window.deployHub.deploy.logs(project, config, pass, envId)
      if (result && !result.ok && result.error) {
        appendLog(`✖ ${result.error}`)
        if (!wasAlreadyStreaming) {
          logsBusyRef.current = false
          setLogsBusy(false)
          setLoggingProjectId(null)
        }
      }
    } finally {
      if (!wasAlreadyStreaming && logsBusyRef.current) {
        logsBusyRef.current = false
        setLogsBusy(false)
        setLoggingProjectId(null)
      }
    }
  }, [appendLog])

  const handleRemoveSelectedDraft = useCallback(() => {
    if (selectedSettingsDraft) void removeDraft(selectedSettingsDraft)
  }, [selectedSettingsDraft])

  const outputLayoutStyle = useMemo(
    () =>
      ({
        '--output-height': outputExpanded ? `${outputHeight}px` : 'var(--output-collapsed-height)'
      }) as CSSProperties,
    [outputExpanded, outputHeight]
  )

  const toggleOutputExpanded = useCallback(() => {
    setOutputExpanded((prev) => {
      const next = !prev
      saveStoredLayout({ outputCollapsed: !next })
      return next
    })
  }, [])

  const closeConfirmDeploy = useCallback(() => setConfirmDeploy(null), [])

  const confirmDeployRun = useCallback(() => {
    const payload = confirmDeployPayloadRef.current
    setConfirmDeploy(null)
    if (!payload || payload.dirty || deployBusyRef.current) return
    const token = beginDeployUi(payload.project.id)
    void runDeployRef.current(payload.project, payload.config, payload.branch, payload.environmentId, token)
  }, [beginDeployUi])

  const onSelectDeployEnvironment = useCallback((projectId: string, envId: string) => {
    setSelectedEnvIds((prev) => ({ ...prev, [projectId]: envId }))
  }, [])

  const abortDeploy = useCallback(() => {
    void window.deployHub.deploy.stop()
    appendLog('— Deploy abort requested…')
  }, [appendLog])

  const closeEnvSetup = useCallback(() => {
    bootstrapGeneratedJsonRef.current = null
    setEnvSetupPendingFolderConfig(false)
    setEnvSetup(null)
  }, [])

  const envSetupProject = useMemo(() => {
    if (!envSetup || !settings) return null
    const saved = settings.projects.find((p) => p.id === envSetup.projectId) ?? null
    if (!saved) return null
    const draft = drafts.find((d) => d.id === saved.id)
    const projectPath = draft?.projectPath.trim() || saved.projectPath.trim()
    return { ...saved, projectPath }
  }, [envSetup, settings, drafts])

  const envSetupCopyFromRelPath = useMemo(() => {
    if (!envSetup || envSetup.mode !== 'add') return undefined
    const envs = environmentsForProject(envSetup.projectId)
    if (!envs.length) return undefined
    const activeId = resolveActiveEnvironmentId(envSetup.projectId)
    return envs.find((e) => e.id === activeId)?.configRelPath ?? envs[0]?.configRelPath
  }, [envSetup, environmentsForProject, resolveActiveEnvironmentId])

  const closeWizard = useCallback(() => {
    const w = wizardRef.current
    if (w?.kind === 'bootstrap') {
      finishProjectBootstrap(null)
      return
    }
    setWizard(null)
  }, [finishProjectBootstrap])

  const onWizardCreated = useCallback(
    (result: { savedPath: string | null; generatedJson?: string }) => {
      const w = wizardRef.current
      if (w?.kind === 'bootstrap') {
        finishProjectBootstrap(result.generatedJson ?? null)
        if (result.generatedJson) {
          appendLog(`[${effectiveProjectName(w.project)}] Folder selection saved for the next step.`)
        }
        return
      }
      if (!result.savedPath) return
      appendLog(`Generated deploy config saved to ${result.savedPath}`)
    },
    [appendLog, finishProjectBootstrap]
  )

  const deployListRows = useMemo(
    () =>
      filteredDeployProjects.map((p) => (
        <ListRow
          key={p.id}
          id={p.id}
          selected={p.id === selectedId}
          streaming={p.id === deployingProjectId || p.id === loggingProjectId}
          title={effectiveProjectName(p)}
          subtitle={p.projectPath || 'No folder selected'}
          onSelectId={selectListId}
        />
      )),
    [filteredDeployProjects, selectedId, deployingProjectId, loggingProjectId, selectListId]
  )

  const settingsListRows = useMemo(
    () =>
      filteredSettingsDrafts.map((d) => (
        <ListRow
          key={d.id}
          id={d.id}
          selected={d.id === selectedId}
          title={projectListTitle(d)}
          subtitle={d.projectPath || 'No folder selected'}
          onSelectId={selectListId}
        />
      )),
    [filteredSettingsDrafts, selectedId, selectListId]
  )

  const sidebarNav = <SidebarNav page={page} onPage={setPage} />

  const outputPane = (
    <OutputPane
      sectionId={outputPaneId}
      outputExpanded={outputExpanded}
      outputHeight={outputHeight}
      liveLogsProjectName={liveLogsProjectName}
      deployInProgress={deployBusy && !liveLogsProjectName}
      onToggleExpanded={toggleOutputExpanded}
      onHeightChange={setOutputHeight}
      onResizing={setLayoutResizing}
    />
  )

  return (
    <div ref={appRootRef} className={`app-root${layoutResizing ? ' is-resizing' : ''}`}>
      <header className="toolbar">
        <div className="toolbar-start">
          <div className="app-brand">
            <img className="app-brand-icon" src="./app-icon.png" width={16} height={16} alt="" decoding="async" />
            <span className="app-brand-title">DeployHub</span>
          </div>
        </div>
      </header>

      <main className="main-pane">
        {settings === null ? (
          <div className="pane-loading" role="status" aria-live="polite">
            <Spinner />
            <span>Loading settings…</span>
          </div>
        ) : (
          <div key={page} className="page-view">
        {page === 'deploy' && settings && (
            <SplitView
              listWidth={listWidth}
              sidebarNav={sidebarNav}
              output={outputPane}
              outputStyle={outputLayoutStyle}
              layoutResizing={layoutResizing}
              onListWidthChange={setListWidth}
              onResizing={setLayoutResizing}
              onListWidthCommit={commitSidebarWidth}
              list={
                <ListPane
                  ariaLabel="Projects"
                  selectedId={selectedId}
                  optionIds={deployListOptionIds}
                  onSelect={selectListId}
                  header={
                    <input
                      className="search"
                      placeholder="Search projects…"
                      value={searchDeploy}
                      onChange={(e) => setSearchDeploy(e.target.value)}
                    />
                  }
                >
                  {!settings.projects.length && (
                    <div className="empty-state">
                      <Icon name="server" size={32} className="empty-state-icon" />
                      <p>Add a project under Projects to start deploying.</p>
                    </div>
                  )}
                  {deployListRows}
                </ListPane>
              }
              detail={
                <DetailPane>
                  {detailDeployProject ? (
                    <ProjectDeployCard
                      key={detailDeployProject.id}
                      project={detailDeployProject}
                      deployBusy={deployBusy}
                      isActiveDeploy={deployingProjectId === detailDeployProject.id}
                      logsBusy={logsBusy}
                      nodeKeys={nodeKeys}
                      nodeLabels={nodeLabels}
                      selectedEnvironmentId={selectedEnvIds[detailDeployProject.id]}
                      onNodeVersionChange={onProjectNodeChange}
                      onDeploy={onDeployCardRequest}
                      onAbortDeploy={abortDeploy}
                      onLogs={onDeployCardLogs}
                      onLog={appendLog}
                      onConfigureEmails={() => setConfigureEmailsProjectId(detailDeployProject.id)}
                      onSelectEnvironment={onSelectDeployEnvironment}
                    />
                  ) : (
                    <DetailEmpty>
                      <Icon name="rocket" size={32} className="empty-state-icon" />
                      <p>Select a project to deploy.</p>
                    </DetailEmpty>
                  )}
                </DetailPane>
              }
            />
        )}

        {page === 'settings' && settings && (
          <SettingsPage
            settings={settings}
            onSave={persist}
            onReloadSettings={load}
            onLog={appendLog}
            listWidth={listWidth}
            sidebarNav={sidebarNav}
            output={outputPane}
            outputStyle={outputLayoutStyle}
            layoutResizing={layoutResizing}
            onListWidthChange={setListWidth}
            onResizing={setLayoutResizing}
            onListWidthCommit={commitSidebarWidth}
          />
        )}

        {page === 'history' && settings && (
          <DeployHistoryPage
            projects={settings.projects}
            selectedId={selectedId}
            search={searchHistory}
            onSearchChange={setSearchHistory}
            onSelectId={selectListId}
            listWidth={listWidth}
            sidebarNav={sidebarNav}
            output={outputPane}
            outputStyle={outputLayoutStyle}
            layoutResizing={layoutResizing}
            onListWidthChange={setListWidth}
            onResizing={setLayoutResizing}
            onListWidthCommit={commitSidebarWidth}
            refreshKey={historyRefreshKey}
            selectedEnvironmentId={selectedId ? selectedEnvIds[selectedId] : undefined}
            onSelectEnvironment={(envId) => {
              if (selectedId) onSelectDeployEnvironment(selectedId, envId)
            }}
          />
        )}

        {page === 'projects' && (
            <SplitView
              listWidth={listWidth}
              sidebarNav={sidebarNav}
              output={outputPane}
              outputStyle={outputLayoutStyle}
              layoutResizing={layoutResizing}
              onListWidthChange={setListWidth}
              onResizing={setLayoutResizing}
              onListWidthCommit={commitSidebarWidth}
              list={
                <ListPane
                  ariaLabel="Project settings"
                  selectedId={selectedId}
                  optionIds={settingsListOptionIds}
                  onSelect={selectListId}
                  header={
                    <div className="list-pane-header-row">
                      <input
                        className="search"
                        placeholder="Search projects…"
                        value={searchSettings}
                        onChange={(e) => setSearchSettings(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-icon btn-compact"
                        onClick={addProject}
                        aria-label="Add project"
                        title="Add project"
                      >
                        <Icon name="plus" />
                      </button>
                    </div>
                  }
                  footer={
                    <button type="button" className="btn btn-subtle btn-block" onClick={downloadTemplate}>
                      Download deploy.config template
                    </button>
                  }
                >
                  {!drafts.length && (
                    <div className="empty-state">
                      <Icon name="repo" size={32} className="empty-state-icon" />
                      <p>Add a project to configure deploy settings.</p>
                    </div>
                  )}
                  {settingsListRows}
                </ListPane>
              }
              detail={
                <DetailPane>
                  {selectedSettingsDraft ? (
                    <ProjectSettingsDetail
                      key={selectedSettingsDraft.id}
                      draft={selectedSettingsDraft}
                      onChange={changeDraft}
                      onSave={saveSelectedDraft}
                      onRemove={handleRemoveSelectedDraft}
                      onAddEnvironment={() => void onAddEnvironment(selectedSettingsDraft.id)}
                      onRenameEnvironment={(envId, name) => void onRenameEnvironment(selectedSettingsDraft.id, envId, name)}
                      onRemoveEnvironment={(envId) => void onRemoveEnvironment(selectedSettingsDraft.id, envId)}
                      onChangeEnvUser={(envId, user) => onChangeEnvUser(selectedSettingsDraft.id, envId, user)}
                      onSelectEnvironment={(envId) => onSelectDeployEnvironment(selectedSettingsDraft.id, envId)}
                      onProjectFolderPicked={(folderPath) =>
                        onProjectFolderPicked(selectedSettingsDraft, folderPath)
                      }
                    />
                  ) : !drafts.length ? (
                    <DetailEmpty>
                      <Icon name="repo" size={32} className="empty-state-icon" />
                      <button type="button" className="btn btn-primary" onClick={addProject}>
                        <Icon name="plus" />
                        Add project
                      </button>
                    </DetailEmpty>
                  ) : (
                    <DetailEmpty>
                      <Icon name="repo" size={32} className="empty-state-icon" />
                      <p>Select a project to edit settings.</p>
                    </DetailEmpty>
                  )}
                </DetailPane>
              }
            />
        )}
          </div>
        )}
      </main>

      {chooseDeployEnvMounted && chooseDeployEnvPayloadRef.current && (
        <ChooseDeployEnvironmentModal
          project={chooseDeployEnvPayloadRef.current.project}
          initialEnvironmentId={
            selectedEnvIds[chooseDeployEnvPayloadRef.current.project.id]
          }
          closing={chooseDeployEnvClosing}
          onClose={closeChooseDeployEnv}
          onContinue={(envId) => void continueDeployFromEnvChoice(envId)}
        />
      )}

      {confirmMounted && confirmDeployPayloadRef.current && (
        <ConfirmDeployModal
          {...confirmDeployPayloadRef.current}
          pathVersion={nodePathVersion}
          closing={confirmClosing}
          onCancel={closeConfirmDeploy}
          onConfirm={confirmDeployRun}
        />
      )}

      {envSetupMounted && envSetupPayloadRef.current && envSetupProject && (
        <EnvironmentSetupModal
          project={envSetupProject}
          mode={envSetupPayloadRef.current.mode}
          existingRelPaths={environmentsForProject(envSetupProject.id).map((e) => e.configRelPath)}
          existingEnvNames={environmentsForProject(envSetupProject.id).map((e) => e.name)}
          copyFromRelPath={envSetupCopyFromRelPath}
          hasPendingFolderConfig={envSetupPendingFolderConfig}
          closing={envSetupClosing}
          onClose={closeEnvSetup}
          onComplete={(result) => void completeEnvSetup(envSetupProject.id, result)}
        />
      )}

      {wizardMounted && wizardPayloadRef.current && (
        <ConfigWizardModal
          projectName={effectiveProjectName(wizardPayloadRef.current.project)}
          envName={wizardPayloadRef.current.envName}
          projectPath={wizardPayloadRef.current.projectPath}
          configRelPath={wizardPayloadRef.current.configRelPath}
          folders={wizardPayloadRef.current.folders}
          suggestions={wizardPayloadRef.current.suggestions}
          bootstrap={wizardPayloadRef.current.kind === 'bootstrap'}
          closing={wizardClosing}
          onClose={closeWizard}
          onCreated={onWizardCreated}
        />
      )}

      {configureEmailsMounted && configureEmailsProject && (
        <ConfigureDeployEmailsModal
          project={configureEmailsProject}
          smtp={settings?.smtp}
          closing={configureEmailsClosing}
          onClose={() => setConfigureEmailsProjectId(null)}
          onSave={(emails) => onSaveDeployEmailSettings(configureEmailsProject.id, emails)}
        />
      )}

      {updateModalState && (
        <UpdateAvailableModal
          state={updateModalState}
          onClose={() => setUpdateDismissed(true)}
          onDownload={() => {
            void window.deployHub.update.download()
          }}
          onInstall={() => {
            void window.deployHub.update.install()
          }}
          onRetryCheck={() => {
            setUpdateDismissed(false)
            void window.deployHub.update.check()
          }}
        />
      )}

    </div>
  )
}