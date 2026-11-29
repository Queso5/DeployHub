import { Menu, dialog, shell, type MenuItemConstructorOptions } from 'electron'
import { dirname } from 'path'
import { existsSync, mkdirSync } from 'fs'
import {
  loadSettingsFromDisk,
  saveSettingsToDisk,
  settingsFilePath
} from '@shared/settingsStore'
import { zoomInMenuClick, zoomOutMenuClick, zoomResetMenuClick } from './zoomShortcuts'
import { requestUpdateCheckFromMenu } from './autoUpdate'

export function openSettingsJsonInEditor(): void {
  const path = settingsFilePath()
  mkdirSync(dirname(path), { recursive: true })
  if (!existsSync(path)) {
    saveSettingsToDisk(loadSettingsFromDisk())
  }

  shell.openPath(path).then((err) => {
    if (err) {
      dialog.showErrorBox('Could not open settings.json', `${err}\n\nPath: ${path}`)
    }
  })
}

export function installAppMenu(): void {
  const isMac = process.platform === 'darwin'

  const fileSubmenu: MenuItemConstructorOptions[] = [
    {
      label: 'Show settings.json in folder',
      click: () => {
        const path = settingsFilePath()
        mkdirSync(dirname(path), { recursive: true })
        if (!existsSync(path)) saveSettingsToDisk(loadSettingsFromDisk())
        shell.showItemInFolder(path)
      }
    },
    { type: 'separator' },
    isMac ? { role: 'close' } : { role: 'quit' }
  ]

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: appName(),
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          } as MenuItemConstructorOptions
        ]
      : []),
    { label: 'File', submenu: fileSubmenu },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { type: 'separator' },
        {
          label: 'Reset Zoom',
          accelerator: 'CommandOrControl+0',
          click: zoomResetMenuClick
        },
        {
          label: 'Zoom In',
          accelerator: 'CommandOrControl+=',
          click: zoomInMenuClick
        },
        {
          label: 'Zoom In',
          accelerator: 'CommandOrControl+numadd',
          visible: false,
          click: zoomInMenuClick
        },
        {
          label: 'Zoom Out',
          accelerator: 'CommandOrControl+-',
          click: zoomOutMenuClick
        },
        {
          label: 'Zoom Out',
          accelerator: 'CommandOrControl+numsub',
          visible: false,
          click: zoomOutMenuClick
        },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    { role: 'windowMenu' },
  {
    label: 'Help',
    submenu: [
      {
        label: 'Check for updates…',
        click: () => {
          requestUpdateCheckFromMenu()
        }
      }
    ]
  }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function appName(): string {
  return 'DeployHub'
}