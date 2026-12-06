import { CalendarDays, ChartColumn, House, Mail, Megaphone, Scale, Settings, Ticket, Users, Wallet, Workflow, type LucideIcon } from 'lucide-react'
import type { AdminNavGroupKey } from './admin-nav'

/**
 * One icon per section, the way Eventbrite's workspaces are each "represented by" one icon (a calendar page for events,
 * a receipt for orders, a bar graph for reports, a gear for settings; START-16OCT/EL-ADMIN-REDESIGN/research-6dec.md).
 * Lucide, the platform's one icon set (CLAUDE.md, Tooling).
 */
export const SECTION_ICONS: Record<AdminNavGroupKey, LucideIcon> = {
  today: House,
  calendar: CalendarDays,
  events: Ticket,
  organisers: Users,
  marketing: Megaphone,
  communications: Mail,
  finance: Wallet,
  analytics: ChartColumn,
  automation: Workflow,
  decisions: Scale,
  settings: Settings,
}
