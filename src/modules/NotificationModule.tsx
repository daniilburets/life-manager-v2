import { NotificationCenter } from '../components/NotificationCenter';
import { Layout } from '../components/Layout';
import type { ShellProps } from '../types/shell';

export function NotificationModule({shell}:{shell:ShellProps}) {
  return <Layout {...shell} sidebarContent={null}>
    <NotificationCenter onSelectTab={shell.onSelectTab} localOnly={shell.localOnly}/>
  </Layout>;
}
