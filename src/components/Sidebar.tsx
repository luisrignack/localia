import { useRef, useState, type ReactNode } from 'react';
import {
  KeyRound,
  Link2Off,
  LogOut,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings2,
  Share2,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { Assistant, AssistantLayout, Conversation, User } from '../lib/types.ts';
import { AssistantTile } from './AssistantTile.tsx';
import { conversationLabel, groupByDate } from '../lib/format.ts';
import { cn, useOnClickOutside } from '../lib/utils.ts';
import { useTheme } from '../lib/theme.tsx';

interface Props {
  open: boolean;
  onClose: () => void;
  collapsed: boolean;
  onCollapse: () => void;
  onInteract: () => void;
  conversations: Conversation[];
  activeId?: string;
  search: string;
  onSearch: (value: string) => void;
  layout: AssistantLayout;
  assistantsEnabled: boolean;
  assistants: Assistant[];
  activeAssistantKey: string | null;
  onSelectAssistant: (assistant: Assistant | null) => void;
  onManageAssistants: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRename: (conversation: Conversation, title: string) => void;
  onTogglePin: (conversation: Conversation) => void;
  onShare: (conversation: Conversation) => void;
  onUnshare: (conversation: Conversation) => void;
  onDelete: (conversation: Conversation) => void;
  user: User;
  onOpenUsers: () => void;
  onOpenAccount: () => void;
  onLogout: () => void;
}

function Dropdown({
  children,
  onClose,
  align = 'right',
  placement = 'below',
}: {
  children: ReactNode;
  onClose: () => void;
  align?: 'left' | 'right';
  placement?: 'below' | 'above';
}) {
  const ref = useRef<HTMLDivElement>(null);
  useOnClickOutside(ref, onClose);

  return (
    <div
      ref={ref}
      className={cn(
        'anim-in absolute z-30 w-44 overflow-hidden rounded-md border border-line bg-surface py-1 shadow-[var(--shadow-soft)]',
        align === 'right' ? 'right-0' : 'left-0',
        placement === 'above' ? 'bottom-full mb-1' : 'mt-1',
      )}
      role="menu"
    >
      {children}
    </div>
  );
}

function MenuItem({
  icon,
  children,
  onClick,
  danger,
}: {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] transition',
        danger
          ? 'text-danger hover:bg-danger/10'
          : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
      )}
    >
      <span className="text-muted">{icon}</span>
      {children}
    </button>
  );
}

function ConversationRow({
  conversation,
  active,
  onSelect,
  onRename,
  onTogglePin,
  onShare,
  onUnshare,
  onDelete,
}: {
  conversation: Conversation;
  active: boolean;
  onSelect: () => void;
  onRename: (title: string) => void;
  onTogglePin: () => void;
  onShare: () => void;
  onUnshare: () => void;
  onDelete: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(conversation.title);

  const commitRename = () => {
    setRenaming(false);
    const title = draft.trim();
    if (title && title !== conversation.title) onRename(title);
    else setDraft(conversation.title);
  };

  return (
    <div className="relative">
      {renaming ? (
        <div className="px-1 py-0.5">
          <input
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commitRename}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitRename();
              if (event.key === 'Escape') {
                setDraft(conversation.title);
                setRenaming(false);
              }
            }}
            className="h-8 w-full rounded-sm border border-accent/50 bg-surface px-2 text-[13px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
            aria-label="Nuevo título"
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={onSelect}
          className={cn(
            'group flex w-full items-center gap-2 rounded-sm px-2.5 py-2 pr-8 text-left text-[13px] transition',
            active
              ? 'bg-surface text-ink shadow-[inset_2px_0_0_var(--c-cyan)]'
              : 'text-ink-soft hover:bg-surface-2 hover:text-ink hover:shadow-[inset_2px_0_0_var(--c-cyan)]',
          )}
          title={conversationLabel(conversation)}
        >
          {conversation.pinned && <Pin size={12} className="shrink-0 text-accent" />}
          {conversation.shareToken && (
            <Share2 size={11} className="shrink-0 text-accent/70" aria-hidden="true" />
          )}
          <span className="truncate">{conversationLabel(conversation)}</span>
        </button>
      )}

      {!renaming && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setMenuOpen((value) => !value);
          }}
          className={cn(
            'absolute right-1 top-1/2 -translate-y-1/2 rounded-sm p-1 text-faint transition hover:bg-surface-3 hover:text-ink focus-visible:bg-surface-3',
            menuOpen && 'bg-surface-3 text-ink',
          )}
          aria-label="Opciones de la conversación"
          aria-expanded={menuOpen}
        >
          <MoreHorizontal size={15} />
        </button>
      )}

      {menuOpen && (
        <Dropdown onClose={() => setMenuOpen(false)} align="right">
          <MenuItem
            icon={<Pencil size={14} />}
            onClick={() => {
              setMenuOpen(false);
              setDraft(conversation.title);
              setRenaming(true);
            }}
          >
            Renombrar
          </MenuItem>
          <MenuItem
            icon={conversation.pinned ? <PinOff size={14} /> : <Pin size={14} />}
            onClick={() => {
              setMenuOpen(false);
              onTogglePin();
            }}
          >
            {conversation.pinned ? 'Quitar de fijadas' : 'Fijar arriba'}
          </MenuItem>
          <MenuItem
            icon={<Share2 size={14} />}
            onClick={() => {
              setMenuOpen(false);
              onShare();
            }}
          >
            Compartir por correo
          </MenuItem>
          {conversation.shareToken && (
            <MenuItem
              icon={<Link2Off size={14} />}
              onClick={() => {
                setMenuOpen(false);
                onUnshare();
              }}
            >
              Dejar de compartir
            </MenuItem>
          )}
          <div className="my-1 h-px bg-line" role="separator" />
          <MenuItem
            icon={<Trash2 size={14} />}
            danger
            onClick={() => {
              setMenuOpen(false);
              onDelete();
            }}
          >
            Eliminar
          </MenuItem>
        </Dropdown>
      )}
    </div>
  );
}

export default function Sidebar({
  open,
  onClose,
  collapsed,
  onCollapse,
  onInteract,
  conversations,
  activeId,
  search,
  onSearch,
  layout,
  assistantsEnabled,
  assistants,
  activeAssistantKey,
  onSelectAssistant,
  onManageAssistants,
  onSelect,
  onNew,
  onRename,
  onTogglePin,
  onShare,
  onUnshare,
  onDelete,
  user,
  onOpenUsers,
  onOpenAccount,
  onLogout,
}: Props) {
  const { theme, toggle } = useTheme();
  const [userMenu, setUserMenu] = useState(false);
  const groups = groupByDate(conversations);
  const initials = (user.displayName || user.username).slice(0, 2).toUpperCase();

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-[282px] shrink-0 flex-col border-r border-line bg-surface-2',
          'transform transition-transform duration-200 md:static md:z-auto md:translate-x-0 md:transition-[margin-left] md:duration-300',
          open ? 'translate-x-0' : '-translate-x-full',
          collapsed ? 'md:-ml-[282px] md:border-r-0' : 'md:ml-0',
        )}
        aria-label="Historial de conversaciones"
        onPointerDown={onInteract}
        onKeyDown={onInteract}
      >
        <div className="flex items-center gap-2 px-3 pb-1 pt-3.5">
          <img
            src="/brand/etecsa-mark.png"
            alt="ETECSA"
            className="h-7 w-7 shrink-0 object-contain dark:hidden"
          />
          <img
            src="/brand/etecsa-mark-dark.png"
            alt="ETECSA"
            className="hidden h-7 w-7 shrink-0 object-contain dark:block"
          />
          <span className="min-w-0 flex-1 leading-[1.15]">
            <span className="block truncate text-[13.5px] font-semibold tracking-[-0.01em]">
              IA Local
            </span>
            <span className="block text-[9px] font-semibold uppercase tracking-[0.18em] text-faint">
              ETECSA
            </span>
          </span>
          <button
            type="button"
            onClick={onCollapse}
            className="ml-auto hidden rounded-sm p-1.5 text-muted transition hover:bg-surface-3 hover:text-ink md:block"
            aria-label="Ocultar historial"
            title="Ocultar historial"
          >
            <PanelLeftClose size={16} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded-sm p-1.5 text-muted hover:bg-surface-3 hover:text-ink md:hidden"
            aria-label="Cerrar menú"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-2.5 pb-2 pt-2">
          <button
            type="button"
            onClick={onNew}
            className="flex h-9 w-full items-center gap-2 rounded-sm border border-line bg-surface px-3 text-[13px] font-medium text-accent transition hover:border-cyan hover:bg-surface-3"
          >
            <Plus size={15} className="text-accent" />
            Nuevo chat
          </button>
        </div>

        {layout === 'sidebar' && assistantsEnabled && (
          <div className="px-2.5 pb-2">
            <div className="flex items-center justify-between px-1 pb-1.5">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.07em] text-faint">
                Asistentes
              </span>
              <button
                type="button"
                onClick={onManageAssistants}
                className="rounded-sm p-1 text-muted transition hover:bg-surface-3 hover:text-ink"
                aria-label="Gestionar asistentes"
                title="Gestionar asistentes"
              >
                <Settings2 size={13} />
              </button>
            </div>
            <div className="as-tray-grid">
              <button
                type="button"
                onClick={() => onSelectAssistant(null)}
                className={cn('as-tray-card', activeAssistantKey === 'general' && 'is-active')}
                aria-pressed={activeAssistantKey === 'general'}
                title="Chat general"
              >
                <AssistantTile assistant={null} size="md" />
                <span className="as-name">Chat general</span>
              </button>
              {assistants.map((assistant) => {
                const active = assistant.id === activeAssistantKey;
                return (
                  <button
                    key={assistant.id}
                    type="button"
                    onClick={() => onSelectAssistant(assistant)}
                    title={assistant.description || assistant.name}
                    className={cn('as-tray-card', active && 'is-active')}
                    aria-pressed={active}
                  >
                    <AssistantTile assistant={assistant} size="md" />
                    <span className="as-name">{assistant.name}</span>
                    {assistant.visibility === 'global' && (
                      <span
                        className="as-global-dot"
                        title="Asistente global publicado por un administrador"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between px-1 pt-1.5 text-[10px] text-faint">
              <span>{assistants.length + 1} visibles</span>
              <button
                type="button"
                onClick={onManageAssistants}
                className="font-semibold text-[var(--as-accent-strong)] transition hover:underline"
              >
                Ver todos
              </button>
            </div>
          </div>
        )}

        <div className="px-2.5 pb-2">
          <div className="relative">
            <Search
              size={14}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint"
            />
            <input
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              placeholder="Buscar conversaciones"
              className="h-8 w-full rounded-sm border border-transparent bg-surface-3/60 pl-8 pr-2 text-[12.5px] text-ink placeholder:text-faint focus:border-cyan focus:bg-surface focus:ring-2 focus:ring-cyan/20 focus:outline-none"
              aria-label="Buscar conversaciones"
            />
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 pb-2">
          {groups.length === 0 && (
            <p className="px-2 py-6 text-center text-[12.5px] text-faint">
              {search ? 'Sin resultados' : 'Todavía no hay conversaciones'}
            </p>
          )}

          {groups.map((group) => (
            <section key={group.label} className="mb-3">
              <h3 className="px-2 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-faint">
                {group.label}
              </h3>
              <div className="space-y-0.5">
                {group.items.map((conversation) => (
                  <ConversationRow
                    key={conversation.id}
                    conversation={conversation}
                    active={conversation.id === activeId}
                    onSelect={() => onSelect(conversation.id)}
                    onRename={(title) => onRename(conversation, title)}
                    onTogglePin={() => onTogglePin(conversation)}
                    onShare={() => onShare(conversation)}
                    onUnshare={() => onUnshare(conversation)}
                    onDelete={() => onDelete(conversation)}
                  />
                ))}
              </div>
            </section>
          ))}
        </nav>

        <div className="relative border-t border-line p-2">
          {userMenu && (
            <Dropdown onClose={() => setUserMenu(false)} align="left" placement="above">
              <MenuItem
                icon={theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
                onClick={() => {
                  toggle();
                  setUserMenu(false);
                }}
              >
                {theme === 'dark' ? 'Tema claro' : 'Tema oscuro'}
              </MenuItem>
              {user.role === 'admin' && (
                <MenuItem
                  icon={<Users size={14} />}
                  onClick={() => {
                    setUserMenu(false);
                    onOpenUsers();
                  }}
                >
                  Usuarios y configuración
                </MenuItem>
              )}
              {user.source !== 'ldap' && (
                <MenuItem
                  icon={<KeyRound size={14} />}
                  onClick={() => {
                    setUserMenu(false);
                    onOpenAccount();
                  }}
                >
                  Cambiar contraseña
                </MenuItem>
              )}
              <MenuItem
                icon={<LogOut size={14} />}
                onClick={() => {
                  setUserMenu(false);
                  onLogout();
                }}
              >
                Cerrar sesión
              </MenuItem>
            </Dropdown>
          )}

          <button
            type="button"
            onClick={() => setUserMenu((value) => !value)}
            className="flex w-full items-center gap-2.5 rounded-sm px-2 py-1.5 text-left transition hover:bg-surface-3"
          >
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent text-[11px] font-semibold text-on-accent">
              {initials}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12.5px] font-medium text-ink">
                {user.displayName}
              </span>
              <span className="block truncate text-[11px] text-faint">
                @{user.username} · {user.role === 'admin' ? 'Administrador' : 'Usuario'}
              </span>
            </span>
            <MoreHorizontal size={15} className="text-faint" />
          </button>
        </div>
      </aside>
    </>
  );
}
