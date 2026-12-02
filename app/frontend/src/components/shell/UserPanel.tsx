import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronsUpDown, Gem, LogOut, Settings } from 'lucide-react';
import { toast } from 'sonner';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { client } from '@/lib/api';
import { resetMockTransport } from '@/lib/agent/adapter';
import { useGuide } from '@/lib/guide/context';
import SettingsDialog from './SettingsDialog';

interface AccountProfile {
  display_name: string;
  plan: string;
  credits: number;
  source: 'auth' | 'default';
}

const FALLBACK_PROFILE: AccountProfile = { display_name: '业务工作空间', plan: '基础版', credits: 0, source: 'default' };

export default function UserPanel() {
  const navigate = useNavigate();
  const { data } = useGuide();
  const shopName = data?.shop.shop_name ?? '护肤旗舰店';
  const engineStatus = data?.shop.engine_status ?? '导购引擎运行中';
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const loadProfile = useCallback(async () => {
    try {
      const response = await client.apiCall.invoke({ url: '/api/v1/account/profile', method: 'GET' });
      setProfile(response.data as AccountProfile);
    } catch {
      setProfile(null);
    }
  }, []);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const view = profile ?? FALLBACK_PROFILE;
  const initial = view.display_name.slice(0, 1) || '智';

  const openSettings = () => {
    setOpen(false);
    setSettingsOpen(true);
  };

  const handleLogout = async () => {
    setOpen(false);
    resetMockTransport();
    window.sessionStorage.clear();
    if (window.localStorage.getItem('token')) {
      // SDK clears the Atoms token, calls the logout endpoint and redirects to '/'.
      await client.auth.logout();
      return;
    }
    toast.success('已退出当前工作空间');
    navigate('/', { replace: true });
    void loadProfile();
  };

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="打开用户面板"
            className="mt-auto hidden w-full items-center gap-2.5 border-t border-hairline px-4 py-3.5 text-left transition-colors hover:bg-panel-2 lg:flex"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-tint text-[12px] font-semibold text-brand">
              {shopName.slice(0, 1)}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-[12.5px] font-medium text-ink-value">{shopName}</p>
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-ok-strong">
                <span className="h-1.5 w-1.5 rounded-full bg-ok" />
                {engineStatus}
              </p>
            </div>
            <ChevronsUpDown className="h-3.5 w-3.5 text-ink-soft" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          sideOffset={8}
          className="w-[280px] rounded-[16px] border-hairline bg-panel p-3 text-ink shadow-[0_12px_32px_rgba(16,24,40,0.14)]"
        >
          <div className="flex items-center gap-2.5 px-1">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-tint text-[13px] font-semibold text-brand">
              {initial}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-medium text-ink-value" data-testid="panel-username">
                {view.display_name}
              </p>
              <span className="mt-0.5 inline-block rounded-full border border-hairline px-1.5 py-[1px] text-[10.5px] text-ink-muted">
                {view.plan}
              </span>
            </div>
            <span
              className="flex items-center gap-1 rounded-full bg-panel-2 px-2.5 py-1 text-[12px] text-ink-value"
              title="可用积分"
              data-testid="panel-credits"
            >
              <Gem className="h-3.5 w-3.5 text-brand" aria-hidden />
              <span className="font-mono-num">{view.credits.toLocaleString('zh-CN')}</span>
            </span>
          </div>

          <div className="my-2.5 h-px bg-hairline" />
          <button
            type="button"
            onClick={openSettings}
            className="flex w-full items-center gap-2 rounded-[8px] px-2 py-2 text-[13px] text-ink hover:bg-panel-2"
          >
            <Settings className="h-4 w-4 text-ink-muted" aria-hidden />
            设置
          </button>
          <div className="my-2.5 h-px bg-hairline" />

          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-1.5 rounded-[10px] bg-panel-2 py-2 text-[13px] text-ink-value hover:bg-hairline"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden />
            退出登录
          </button>
        </PopoverContent>
      </Popover>

      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </>
  );
}
