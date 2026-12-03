import { useCallback, useEffect, useState } from 'react';
import type { ActionView, GameView, TurnResult } from '../../../shared/types.ts';
import { ApiError, api } from '../api.ts';
import ActionBoard from './ActionBoard.tsx';
import ActionModal from './ActionModal.tsx';
import BasePanel from './BasePanel.tsx';
import CharacterPanel from './CharacterPanel.tsx';
import EndScreen from './EndScreen.tsx';
import EscapeModal from './EscapeModal.tsx';
import EventModal from './EventModal.tsx';
import EscapePlanner from './EscapePlanner.tsx';
import IntroGuide from './IntroGuide.tsx';
import InventoryPanel from './InventoryPanel.tsx';
import WeatherCard from './WeatherCard.tsx';
import JournalPanel from './JournalPanel.tsx';
import MapPanel from './MapPanel.tsx';
import ResultModal from './ResultModal.tsx';
import TopBar from './TopBar.tsx';
import Vitals from './Vitals.tsx';

type SideTab = 'map' | 'inv' | 'base' | 'char' | 'journal';
type MobileTab = 'actions' | 'status' | 'map' | 'inv' | 'journal';

export type Act =(path: string, body: Record<string, unknown>, opts?: { quiet?: boolean }) => Promise<boolean>;

export default function Game({ initial, onExit, onNew }: { initial: GameView; onExit: () => void; onNew: () => void }) {
  const [view, setView] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; kind: 'err' | 'ok' } | null>(null);
  const [result, setResult] = useState<TurnResult | null>(() => (initial.day === 1 && initial.slot === 0 && initial.version === 0 ? initial.last : null));
  const [selected, setSelected] = useState<ActionView | null>(null);
  const [side, setSide] = useState<SideTab>('map');
  const [mobile, setMobile] = useState<MobileTab>('actions');
  const [showEnd, setShowEnd] = useState(true);
  const isFresh = initial.day === 1 && initial.slot === 0 && initial.version === 0;
  const [introOpen, setIntroOpen] = useState(isFresh); // the feature guide opens at the start of every new run
  const [planner, setPlanner] = useState<{ method?: 'raft' | 'desperate' | 'signal' } | null>(null);
  // escape actions open the escape planner (difficulty + penalties) instead of a bare confirm
  const pickAction = (a: ActionView) => {
    if (a.id === 'escape_raft') return setPlanner({ method: 'raft' });
    if (a.id === 'escape_desperate') return setPlanner({ method: 'desperate' });
    setSelected(a);
  };

  const closeIntro = () => setIntroOpen(false);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // keep the URL shareable / reload-safe
  useEffect(() => {
    const url = new URL(location.href);
    url.searchParams.set('run', view.id);
    history.replaceState(null, '', url);
    return () => {
      const u = new URL(location.href);
      u.searchParams.delete('run');
      history.replaceState(null, '', u);
    };
  }, [view.id]);

  const act: Act = useCallback(
    async (path, body, opts) => {
      if (busy) return false;
      setBusy(true);
      try {
        const { view: v } = await api.act(view.id, path, { ...body, version: view.version });
        setView(v);
        if (opts?.quiet) {
          const txt = v.last?.changes.map((c) => c.text).join(' · ');
          if (txt) setToast({ text: txt, kind: 'ok' });
          if (v.last && (v.last.narrative.length || v.last.notices.length)) setResult(v.last);
        } else if (v.last) {
          // a quick job with nothing to roll and nothing new happening (add wood, fill bottles…)
          // only needs a passing note, not a dialog to dismiss
          const small =
            path === 'action' && !v.last.roll && !v.last.notices.length && v.last.timeAdvanced === 0 && !v.pending && !v.escape && v.status === 'playing';
          if (small) setToast({ text: [`${v.last.icon} ${v.last.title}`, ...v.last.changes.map((c) => c.text)].join(' · '), kind: 'ok' });
          else setResult(v.last);
        }
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.view) setView(e.view);
        setToast({ text: (e as Error).message, kind: 'err' });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy, view.id, view.version],
  );

  const ended = view.status !== 'playing';
  const pickSide = (t: SideTab) => {
    setSide(t);
    setMobile(t === 'base' ? 'inv' : t === 'char' ? 'status' : (t as MobileTab));
  };

  return (
    <div className="game">
      <TopBar
        view={view}
        onExit={onExit}
        onHelp={() => setIntroOpen(true)}
        onEscape={() => setPlanner({})}
      />
      <div className="layout">
        <div className="col" data-hidden={mobile !== 'status'}>
          <Vitals
            view={view}
            act={act}
            onOpenCharacter={() => {
              pickSide('char');
              // phones: the sheet sits further down this same tab (hidden, and so skipped, on desktop);
              // bring its top just below the sticky top bar
              const sheet = document.querySelector('.only-narrow .card');
              if (sheet && sheet.getClientRects().length) {
                const bar = document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0;
                window.scrollBy(0, sheet.getBoundingClientRect().top - bar - 8);
              }
            }}
          />
          {/* phones: the status tab also holds the character sheet (desktop keeps it in the side tabs) */}
          <div className="only-narrow">
            <CharacterPanel view={view} act={act} />
          </div>
        </div>
        <div className="col" data-hidden={mobile !== 'actions'}>
          <WeatherCard view={view} />
          <ActionBoard view={view} onPick={pickAction} />
        </div>
        <div className="col" data-hidden={mobile === 'actions' || mobile === 'status'}>
          <div className="tabs">
            {(
              [
                ['map', 'Bản đồ'],
                ['inv', 'Hành trang'],
                ['base', 'Căn cứ'],
                ['char', view.attrPoints > 0 ? 'Nhân vật •' : 'Nhân vật'],
                ['journal', 'Nhật ký'],
              ] as [SideTab, string][]
            ).map(([k, label]) => (
              <button key={k} className={side === k ? 'on' : ''} onClick={() => pickSide(k)}>
                {label}
              </button>
            ))}
          </div>
          {side === 'map' && (
            <MapPanel
              view={view}
              onTravel={(key) => {
                const a = view.actions.find((x) => x.key === key);
                if (a) setSelected(a);
              }}
            />
          )}
          {side === 'inv' && <InventoryPanel view={view} act={act} />}
          {side === 'base' && <BasePanel view={view} />}
          {side === 'char' && <CharacterPanel view={view} act={act} />}
          {side === 'journal' && <JournalPanel view={view} />}
        </div>
      </div>

      <nav className="mobile-nav">
        {(
          [
            ['actions', '🎲', 'Hành động'],
            ['status', '❤️', 'Trạng thái'],
            ['map', '🗺️', 'Bản đồ'],
            ['inv', '🎒', 'Hành trang'],
            ['journal', '📓', 'Nhật ký'],
          ] as [MobileTab, string, string][]
        ).map(([k, ic, label]) => (
          <button
            key={k}
            className={mobile === k ? 'on' : ''}
            onClick={() => {
              setMobile(k);
              if (k === 'map' || k === 'inv' || k === 'journal') setSide(k);
            }}
          >
            <span>{ic}</span>
            {label}
          </button>
        ))}
      </nav>

      {selected && !result && (
        <ActionModal
          action={view.actions.find((a) => a.key === selected.key) ?? selected}
          busy={busy}
          onClose={() => setSelected(null)}
          onConfirm={async (sacrifice) => {
            const ok = await act('action', sacrifice ? { key: selected.key, sacrifice } : { key: selected.key });
            if (ok) setSelected(null);
          }}
        />
      )}
      {introOpen && <IntroGuide onClose={closeIntro} />}
      {planner && !result && !selected && (
        <EscapePlanner
          view={view}
          busy={busy}
          act={act}
          initial={planner.method}
          onClose={() => setPlanner(null)}
          onPickAction={(a) => {
            setPlanner(null);
            setSelected(a);
          }}
        />
      )}
      {!introOpen && result && <ResultModal result={result} onClose={() => setResult(null)} />}
      {!introOpen && !result && !ended && view.escape && <EscapeModal view={view} busy={busy} act={act} />}
      {!introOpen && !result && !ended && !view.escape && view.pending && <EventModal event={view.pending} busy={busy} act={act} />}
      {!result && ended && showEnd && <EndScreen view={view} onExit={onExit} onNew={onNew} onClose={() => setShowEnd(false)} />}
      {toast && (
        <div className="toast" style={toast.kind === 'ok' ? { background: '#16342b', borderColor: 'var(--good)', color: '#d9f5cf' } : undefined}>
          {toast.text}
        </div>
      )}
    </div>
  );
}
