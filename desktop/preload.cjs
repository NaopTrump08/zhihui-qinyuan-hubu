const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('qinyuanDesktop', {
  kind: 'windows',
  version: '1.3.3',
  notify: (payload) => ipcRenderer.invoke('desktop:notify', payload),
  scheduleReminders: (items) => ipcRenderer.invoke('desktop:schedule', items),
  clearScheduledReminders: () => ipcRenderer.invoke('desktop:clear'),
  closeActiveNotification: () => ipcRenderer.invoke('desktop:close-active'),
  notificationSupported: () => ipcRenderer.invoke('desktop:notification-supported'),
  openNotificationSettings: () => ipcRenderer.invoke('desktop:open-notification-settings'),
});
