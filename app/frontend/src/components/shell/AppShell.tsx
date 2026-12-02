import { NavLink, Link, useLocation, useSearchParams } from 'react-router-dom';
import { BarChart3, CircleDot, MessageSquareText, Package, Plus, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react';
import { GuideProvider, useGuide } from '@/lib/guide/context';
import { cn } from '@/lib/utils';
import PhonePreview from '@/components/guide/PhonePreview';
import UserPanel from './UserPanel';

interface NavItem {
  to: string;
  label: string;
  hint: string;
  icon: LucideIcon;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/report', label: '导购战报', hint: '归因 GMV 与转化', icon: BarChart3 },
  { to: '/products', label: '商品知识库', hint: '参数与成分结构化', icon: Package },
  { to: '/redlines', label: '推品与红线', hint: '主推款与违禁词', icon: ShieldCheck },
  { to: '/orb', label: '精灵球配置', hint: '外观与主动气泡', icon: CircleDot },
];

function Sidebar() {
  const location = useLocation();
  const [params] = useSearchParams();
  const { sessions } = useGuide();
  const activeSession = location.pathname === '/' ? Number(params.get('session') ?? 0) : 0;

  return (
    <aside className="flex shrink-0 flex-col border-hairline bg-panel lg:sticky lg:top-0 lg:h-screen lg:w-[220px] lg:border-r">
      <Link to="/" className="flex items-center gap-2.5 px-5 pb-4 pt-5" aria-label="返回导购沙盒">
        <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-gradient-to-br from-brand to-ok text-white shadow-sm">
          <Sparkles className="h-4 w-4" aria-hidden />
        </span>
        <span className="text-[15px] font-semibold tracking-tight text-ink-value">智品导购大脑</span>
      </Link>

      <nav className="flex gap-1 overflow-x-auto px-3 pb-2 lg:flex-col lg:overflow-visible" aria-label="业务模块">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'group flex shrink-0 items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-[13.5px] transition-colors',
                  isActive ? 'bg-brand-tint font-medium text-brand' : 'text-ink hover:bg-panel-2 hover:text-ink-value',
                )
              }
            >
              <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
              <span className="flex flex-col leading-tight">
                {item.label}
                <span className="hidden text-[11px] font-normal text-ink-soft lg:block">{item.hint}</span>
              </span>
            </NavLink>
          );
        })}
      </nav>

      <div className="mt-3 hidden min-h-0 flex-1 flex-col border-t border-hairline px-3 pt-4 lg:flex">
        <div className="flex items-center justify-between px-2 pb-2">
          <p className="text-[12px] font-medium text-ink-muted">测试对话记录</p>
          <Link
            to="/?new=1"
            className="grid h-6 w-6 place-items-center rounded-md text-ink-muted hover:bg-panel-2 hover:text-brand"
            aria-label="新建测试对话"
            title="新建测试对话"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </div>
        <div className="scrollbar-slim min-h-0 flex-1 space-y-0.5 overflow-y-auto pb-3">
          {sessions.length === 0 && <p className="px-2 py-2 text-[12px] text-ink-soft">暂无售前导购测试记录</p>}
          {sessions.map((session) => (
            <Link
              key={session.id}
              to={`/?session=${session.id}`}
              title={session.title}
              className={cn(
                'flex items-center gap-2 rounded-[8px] px-2 py-2 text-[12.5px] transition-colors',
                activeSession === session.id ? 'bg-panel-2 font-medium text-ink-value' : 'text-ink-muted hover:bg-panel-2 hover:text-ink',
              )}
            >
              <MessageSquareText className="h-3.5 w-3.5 shrink-0 text-ink-soft" aria-hidden />
              <span className="truncate">{session.title}</span>
            </Link>
          ))}
        </div>
      </div>

      <UserPanel />
    </aside>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <GuideProvider>
      <div className="min-h-screen bg-canvas text-ink">
        <div className="flex min-h-screen flex-col lg:h-screen lg:flex-row lg:overflow-hidden">
          <Sidebar />
          <main className="min-w-0 flex-1 lg:h-screen lg:overflow-hidden">{children}</main>
          <aside className="hidden w-[340px] shrink-0 border-l border-hairline bg-panel xl:block xl:h-screen" aria-label="C端小程序精灵球实时预览">
            <PhonePreview />
          </aside>
        </div>
      </div>
    </GuideProvider>
  );
}

/** Scroll container for module pages inside the fixed-height shell. */
export function PageScroll({ children }: { children: React.ReactNode }) {
  return (
    <div className="scrollbar-slim h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[1120px] px-5 py-6 lg:px-7">{children}</div>
    </div>
  );
}
