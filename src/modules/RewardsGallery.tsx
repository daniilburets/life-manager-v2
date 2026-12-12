import { useLiveQuery } from 'dexie-react-hooks';
import { Trophy } from 'lucide-react';
import { Layout } from '../components/Layout';
import { RewardImage } from '../components/RewardImage';
import { db } from '../lib/db';
import { projectRewardForDisplay } from '../lib/projectRewards';
import type { ShellProps } from '../types/shell';

const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

export default function RewardsGallery({ shell }: { shell: ShellProps }) {
  const rewards = useLiveQuery(async () => {
    const projects = await db.projects.filter(p=>!p.is_deleted&&p.entity_kind==='project').toArray();
    return projects.flatMap(project=>{
      const reward=projectRewardForDisplay(project);
      return reward?[{project,reward}]:[];
    }).sort((a,b)=>b.reward.earned_at.localeCompare(a.reward.earned_at)||a.project.name.localeCompare(b.project.name,'ru'));
  }, []);

  return (
    <Layout {...shell} sidebarContent={null}>
      <div className="mb-4 flex items-center gap-2">
        <Trophy size={22} aria-hidden="true" />
        <h1 className="text-lg font-semibold">Витрина наград</h1>
        {rewards && <span className="badge font-mono">{rewards.length}</span>}
      </div>
      {!rewards ? <p role="status" className="text-sm text-ink-muted">Загрузка наград…</p>
        : rewards.length === 0
          ? <p className="card text-sm text-ink-muted">Здесь появятся награды за завершённые проекты.</p>
          : <ul className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {rewards.map(({project:p,reward}) => (
              <li key={p.id} className="card min-w-0 space-y-2">
                <RewardImage src={reward.image_url} alt={reward.title} className="aspect-square w-full" />
                <p className="break-words font-semibold">{reward.title}</p>
                {reward.title!==p.name && <p className="break-words text-xs text-ink-muted">Проект: {p.name}</p>}
                {(reward.xp > 0 || reward.sapphires > 0) && (
                  <p className="text-xs text-ink-muted">
                    {reward.legacy?'Настроенная награда:':'Получено:'} {reward.xp > 0 && <span>+{number.format(reward.xp)} XP</span>}
                    {reward.xp > 0 && reward.sapphires > 0 && ' · '}
                    {reward.sapphires > 0 && <span>+{number.format(reward.sapphires)} сапф.</span>}
                  </p>
                )}
              </li>
            ))}
          </ul>}
    </Layout>
  );
}
