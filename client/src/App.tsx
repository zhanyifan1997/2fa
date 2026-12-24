import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { SecretItem } from '@shared/types';
import { AppShell, type NavTab } from './components/AppShell';
import { SecretFormModal, type SecretFormValues } from './components/SecretFormModal';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { api, useServerClock, useSmoothNow } from './lib/api';
import { InstantOtpView } from './views/InstantOtpView';
import { SettingsView } from './views/SettingsView';
import { TransferView } from './views/TransferView';
import { VaultView } from './views/VaultView';

function MainApp() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { offsetMs, synced, resync } = useServerClock();
  const nowMs = useSmoothNow(offsetMs);

  const [activeTab, setActiveTab] = useState<NavTab>('instant');
  const [items, setItems] = useState<SecretItem[]>([]);
  const [vaultLoading, setVaultLoading] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<SecretItem | null>(null);
  const [initialFormValues, setInitialFormValues] = useState<Partial<SecretFormValues> | null>(
    null
  );

  const fetchVault = useCallback(async () => {
    if (!user) {
      setItems([]);
      return;
    }
    setVaultLoading(true);
    try {
      const res = await api.listSecrets();
      setItems(res.items);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '获取密钥库失败', 'error');
    } finally {
      setVaultLoading(false);
    }
  }, [user, showToast]);

  useEffect(() => {
    if (user) {
      fetchVault();
    } else {
      setItems([]);
    }
  }, [user, fetchVault]);

  const existingGroups = useMemo(() => {
    const set = new Set<string>();
    items.forEach((i) => {
      if (i.groupName.trim()) set.add(i.groupName.trim());
    });
    return Array.from(set);
  }, [items]);

  const handleOpenAdd = (prefill?: Partial<SecretFormValues>) => {
    if (!user) {
      setActiveTab('vault');
      showToast('请先登录以保存密钥到个人密钥库', 'info');
      return;
    }
    setEditingItem(null);
    setInitialFormValues(prefill || null);
    setFormOpen(true);
  };

  const handleOpenEdit = (item: SecretItem) => {
    setEditingItem(item);
    setInitialFormValues(null);
    setFormOpen(true);
  };

  const handleSubmitForm = async (values: SecretFormValues) => {
    if (editingItem) {
      await api.updateSecret(editingItem.id, values);
      showToast('密钥已更新');
    } else {
      await api.createSecret(values);
      showToast('已保存到密钥库');
      setActiveTab('vault');
    }
    await fetchVault();
  };

  return (
    <AppShell activeTab={activeTab} onSelectTab={setActiveTab} clockSynced={synced}>
      {activeTab === 'instant' && (
        <InstantOtpView nowMs={nowMs} onSaveToVault={handleOpenAdd} />
      )}
      {activeTab === 'vault' && (
        <VaultView
          items={items}
          loading={vaultLoading}
          nowMs={nowMs}
          onRefresh={fetchVault}
          onOpenAdd={() => handleOpenAdd()}
          onOpenEdit={handleOpenEdit}
          onGoTransfer={() => setActiveTab('transfer')}
        />
      )}
      {activeTab === 'transfer' && (
        <TransferView items={items} onRefresh={fetchVault} />
      )}
      {activeTab === 'settings' && (
        <SettingsView clockSynced={synced} offsetMs={offsetMs} onResyncClock={resync} />
      )}

      <SecretFormModal
        open={formOpen}
        editingItem={editingItem}
        initialValues={initialFormValues}
        existingGroups={existingGroups}
        nowMs={nowMs}
        onClose={() => setFormOpen(false)}
        onSubmit={handleSubmitForm}
      />
    </AppShell>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <MainApp />
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
