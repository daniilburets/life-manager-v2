import { db, upsertLocal } from './db';
import type { Project, ProjectReward } from '../types/models';

function configured(p: Project): boolean {
  return Boolean(p.virtual_reward_title?.trim()||p.virtual_reward_image_url?.trim()||Number(p.reward_xp)>0||Number(p.reward_sapphires)>0);
}

function rewardSnapshot(p: Project, earned_at: string, xp: number, sapphires: number): ProjectReward {
  return { title:p.virtual_reward_title?.trim()||p.name, image_url:p.virtual_reward_image_url?.trim()||null, xp, sapphires, earned_at };
}

export function projectRewardForDisplay(p: Project): ProjectReward|null {
  // Legacy offline data predates the reward snapshot; display the configured
  // trophy without asserting it was credited or changing current balances.
  if(p.earned_reward===undefined&&p.status==='completed'&&configured(p)){
    return {...rewardSnapshot(p,p.updated_at,Number(p.reward_xp)||0,Number(p.reward_sapphires)||0),legacy:true};
  }
  return p.earned_reward??null;
}

export async function saveProject(id:string|undefined, values:Partial<Project>){
  return db.transaction('rw',db.projects,db.game_metrics,db.sync_queue,async()=>{
    const current=id?await db.projects.get(id):undefined;
    if(id&&(!current||current.is_deleted))throw new Error('Запись больше не существует');
    const merged={...current,...values} as Project;
    let snapshot=current?projectRewardForDisplay(current):null;
    if(snapshot&&('virtual_reward_title' in values||'virtual_reward_image_url' in values)){
      snapshot={...snapshot,title:merged.virtual_reward_title?.trim()||merged.name,image_url:merged.virtual_reward_image_url?.trim()||null};
    }
    let awarded=false;
    if(merged.entity_kind==='project'&&merged.status==='completed'&&current?.status!=='completed'&&!snapshot&&configured(merged)){
      const credit=async(code:string, amount:number)=>{
        if(!amount)return 0;
        if(!Number.isFinite(amount)||amount<0)throw new Error('Введите неотрицательную награду');
        const metric=await db.game_metrics.where('code').equals(code).filter(m=>!m.is_deleted).first();
        if(!metric)throw new Error('Игровая метрика недоступна: '+code);
        const previous=Number(metric.current_value);
        const next=Number(Math.min(metric.max_value??Infinity,Math.max(metric.min_value??-Infinity,previous+amount)).toFixed(2));
        await upsertLocal('game_metrics',{...metric,current_value:next});
        return Math.max(0,Number((next-previous).toFixed(2)));
      };
      const xp=await credit('xp',Number(merged.reward_xp||0));
      const sapphires=await credit('sapphires',Number(merged.reward_sapphires||0));
      snapshot=rewardSnapshot(merged,new Date().toISOString(),xp,sapphires);
      awarded=true;
    }
    const project=await upsertLocal<Project>('projects',{...merged,earned_reward:snapshot});
    return {project,awarded};
  });
}
