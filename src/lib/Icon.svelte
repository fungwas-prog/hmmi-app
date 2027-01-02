<script module lang="ts">
  import type { IconName, LucideName } from '../../shared/icons';
  import {
    AlarmClock,
    Languages,
    ChevronRight,
    ChevronDown,
    Ellipsis,
    Plus,
    Check,
    Search,
    Banknote,
    Briefcase,
    Cake,
    Calendar,
    Camera,
    ChevronLeft,
    Church,
    Clapperboard,
    Clock,
    Copy,
    Download,
    Feather,
    FileText,
    Folder,
    Hand,
    Hospital,
    Hourglass,
    Image,
    Lightbulb,
    LifeBuoy,
    Link,
    Megaphone,
    MessageCircle,
    Mic,
    Monitor,
    NotebookPen,
    Paperclip,
    Pencil,
    PenLine,
    Phone,
    Plane,
    Printer,
    Radio,
    Receipt,
    Repeat,
    ScrollText,
    Shuffle,
    Smartphone,
    Sparkles,
    Star,
    Thermometer,
    ThumbsDown,
    ThumbsUp,
    Timer,
    TreeDeciduous,
    TriangleAlert,
    Users,
    Volume2,
    Play,
    Pause,
    SkipBack,
    SkipForward,
    X,
    type IconNode,
  } from 'lucide';

  /** Icons from the Lucide set (same grid and stroke), by the names the app uses. */
  export const LUCIDE = {
    copy: Copy,
    speaker: Volume2,
    print: Printer,
    download: Download,
    edit: Pencil,
    publish: Megaphone,
    programme: ScrollText,
    team: Users,
    tree: TreeDeciduous,
    receipt: Receipt,
    attach: Paperclip,
    camera: Camera,
    calendar: Calendar,
    radio: Radio,
    video: Clapperboard,
    writing: PenLine,
    cake: Cake,
    phone: Smartphone,
    call: Phone,
    hospital: Hospital,
    church: Church,
    image: Image,
    link: Link,
    folder: Folder,
    star: Star,
    alert: TriangleAlert,
    screen: Monitor,
    shuffle: Shuffle,
    tip: Lightbulb,
    alarm: AlarmClock,
    repeat: Repeat,
    sick: Thermometer,
    travel: Plane,
    funeral: Feather,
    work: Briefcase,
    mic: Mic,
    hand: Hand,
    like: ThumbsUp,
    dislike: ThumbsDown,
    file: FileText,
    chat: MessageCircle,
    clock: Clock,
    cash: Banknote,
    help: LifeBuoy,
    celebrate: Sparkles,
    waiting: Hourglass,
    notes: NotebookPen,
    timer: Timer,
    back: ChevronLeft,
    close: X,
    play: Play,
    pause: Pause,
    prev: SkipBack,
    next: SkipForward,
    search: Search,
    language: Languages,
    forward: ChevronRight,
    down: ChevronDown,
    dots: Ellipsis,
    plus: Plus,
    check: Check,
  } satisfies Record<LucideName, IconNode>;

  export type { IconName };
</script>

<script lang="ts">
  /**
   * The app's icons: one set of 24 px stroke drawings in the brand's colour (currentColor),
   * the same on every phone and computer. The active tab draws heavier, with a soft fill.
   */
  let { name, size = 22, active = false }: { name: IconName; size?: number; active?: boolean } = $props();

  type Shape =
    | { tag: 'path'; d: string; tint?: boolean }
    | { tag: 'circle'; cx: number; cy: number; r: number; tint?: boolean }
    | { tag: 'rect'; x: number; y: number; width: number; height: number; rx?: number; tint?: boolean };

  const ICONS: Record<Exclude<IconName, LucideName>, Shape[]> = {
    home: [{ tag: 'path', d: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z', tint: true }],
    checkin: [
      { tag: 'rect', x: 3.5, y: 3.5, width: 17, height: 17, rx: 3, tint: true },
      { tag: 'path', d: 'M8.5 12.2 11 14.7 15.8 9.5' },
    ],
    register: [
      { tag: 'rect', x: 8, y: 2.5, width: 8, height: 3.5, rx: 1 },
      { tag: 'path', d: 'M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2', tint: true },
      { tag: 'path', d: 'M8 11h8M8 15h8M8 19h5' },
    ],
    finance: [
      { tag: 'rect', x: 2.5, y: 6, width: 19, height: 12, rx: 2, tint: true },
      { tag: 'circle', cx: 12, cy: 12, r: 2.5 },
      { tag: 'path', d: 'M6 12h.01M18 12h.01' },
    ],
    expenses: [
      { tag: 'path', d: 'M5 3h14v18l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21z', tint: true },
      { tag: 'path', d: 'M8.5 8.5h7M8.5 12.5h7M8.5 16h4' },
    ],
    care: [
      {
        tag: 'path',
        d: 'M12 20.5s-7.5-4.7-9-9.2C1.9 7.9 4.2 4.5 7.5 4.5c1.9 0 3.5 1 4.5 2.5 1-1.5 2.6-2.5 4.5-2.5 3.3 0 5.6 3.4 4.5 6.8-1.5 4.5-9 9.2-9 9.2z',
        tint: true,
      },
    ],
    people: [
      { tag: 'circle', cx: 9, cy: 8, r: 3.2, tint: true },
      { tag: 'path', d: 'M2.5 19.5a6.5 6.5 0 0 1 13 0' },
      { tag: 'circle', cx: 16.5, cy: 9.5, r: 2.3 },
      { tag: 'path', d: 'M17 14.2a4.5 4.5 0 0 1 4.5 4.8' },
    ],
    hymns: [
      { tag: 'path', d: 'M9 17.5V6l11-2v11.5' },
      { tag: 'circle', cx: 6.5, cy: 17.5, r: 2.5, tint: true },
      { tag: 'circle', cx: 17.5, cy: 15.5, r: 2.5, tint: true },
    ],
    bible: [
      { tag: 'path', d: 'M2.5 5.5A2.5 2.5 0 0 1 5 3h7v17H5a2.5 2.5 0 0 0-2.5 2z', tint: true },
      { tag: 'path', d: 'M21.5 5.5A2.5 2.5 0 0 0 19 3h-7v17h7a2.5 2.5 0 0 1 2.5 2z', tint: true },
    ],
    messages: [
      { tag: 'rect', x: 3, y: 5, width: 18, height: 14, rx: 2, tint: true },
      { tag: 'path', d: 'M3.5 7 12 13l8.5-6' },
    ],
    deacons: [
      {
        tag: 'path',
        d: 'M14.7 6.3a4.5 4.5 0 0 0-5.4 6.4L4 18a1.4 1.4 0 0 0 2 2l5.3-5.3a4.5 4.5 0 0 0 6.4-5.4l-2.6 2.6-2.2-2.2z',
        tint: true,
      },
    ],
    roles: [
      { tag: 'path', d: 'M12 3 19 6v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z', tint: true },
      { tag: 'path', d: 'M9.2 12.2 11.2 14.2 15 10' },
    ],
    library: [
      { tag: 'path', d: 'M6.5 3H19a1 1 0 0 1 1 1v16H6.5A2.5 2.5 0 0 1 4 17.5v-12A2.5 2.5 0 0 1 6.5 3z', tint: true },
      { tag: 'path', d: 'M4 17.5A2.5 2.5 0 0 1 6.5 15H20M9 8h6M9 11.5h4' },
    ],
    admin: [
      { tag: 'path', d: 'M4 6h16M4 12h16M4 18h16' },
      { tag: 'circle', cx: 8, cy: 6, r: 2, tint: true },
      { tag: 'circle', cx: 16, cy: 12, r: 2, tint: true },
      { tag: 'circle', cx: 11, cy: 18, r: 2, tint: true },
    ],
    // Cells: three homes in a ring.
    cells: [
      { tag: 'circle', cx: 12, cy: 6.5, r: 3, tint: true },
      { tag: 'circle', cx: 6, cy: 16.5, r: 3, tint: true },
      { tag: 'circle', cx: 18, cy: 16.5, r: 3, tint: true },
      { tag: 'path', d: 'M9.8 8.7 7.6 13.9M14.2 8.7l2.2 5.2M9 16.5h6' },
    ],
    planner: [
      { tag: 'rect', x: 3, y: 4.5, width: 18, height: 16.5, rx: 2, tint: true },
      { tag: 'path', d: 'M8 2.5v4M16 2.5v4M3 9.5h18M8 14h3M13 14h3' },
    ],
    guide: [
      { tag: 'circle', cx: 12, cy: 12, r: 9, tint: true },
      { tag: 'path', d: 'M9.6 9.5a2.5 2.5 0 0 1 4.7.9c0 1.6-2.3 2.1-2.3 3.6M12 17.3h.01' },
    ],
    more: [
      { tag: 'rect', x: 4, y: 4, width: 6.5, height: 6.5, rx: 1.5, tint: true },
      { tag: 'rect', x: 13.5, y: 4, width: 6.5, height: 6.5, rx: 1.5, tint: true },
      { tag: 'rect', x: 4, y: 13.5, width: 6.5, height: 6.5, rx: 1.5, tint: true },
      { tag: 'rect', x: 13.5, y: 13.5, width: 6.5, height: 6.5, rx: 1.5, tint: true },
    ],
    account: [
      { tag: 'circle', cx: 12, cy: 12, r: 9, tint: true },
      { tag: 'circle', cx: 12, cy: 9.5, r: 2.5 },
      { tag: 'path', d: 'M7 18.2a5.5 5.5 0 0 1 10 0' },
    ],
    bell: [
      { tag: 'path', d: 'M18 8.5a6 6 0 1 0-12 0c0 5.5-2 7-2 7h16s-2-1.5-2-7z', tint: true },
      { tag: 'path', d: 'M10 19a2 2 0 0 0 4 0' },
    ],
    eye: [
      { tag: 'path', d: 'M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z', tint: true },
      { tag: 'circle', cx: 12, cy: 12, r: 2.5 },
    ],
    flask: [
      { tag: 'path', d: 'M9 3h6M10 3v5.5L5.2 17a2 2 0 0 0 1.7 3h10.2a2 2 0 0 0 1.7-3L14 8.5V3', tint: true },
      { tag: 'path', d: 'M7.5 14.5h9' },
    ],
  };

  const shapes = $derived(name in LUCIDE ? null : ICONS[name as keyof typeof ICONS]);
  const lucide = $derived(name in LUCIDE ? LUCIDE[name as keyof typeof LUCIDE] : null);
  const strokeWidth = $derived(active ? 2.2 : 1.75);
  const fill = (s: Shape) => (active && s.tint ? 'currentColor' : 'none');
  const fillOpacity = (s: Shape) => (active && s.tint ? 0.14 : undefined);
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={strokeWidth}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  class="svg-icon"
>
  {#each lucide ?? [] as [tag, attrs], i (i)}
    <svelte:element this={tag} {...attrs} />
  {/each}
  {#each shapes ?? [] as s, i (i)}
    {#if s.tag === 'path'}
      <path d={s.d} fill={fill(s)} fill-opacity={fillOpacity(s)} />
    {:else if s.tag === 'circle'}
      <circle cx={s.cx} cy={s.cy} r={s.r} fill={fill(s)} fill-opacity={fillOpacity(s)} />
    {:else}
      <rect x={s.x} y={s.y} width={s.width} height={s.height} rx={s.rx} fill={fill(s)} fill-opacity={fillOpacity(s)} />
    {/if}
  {/each}
</svg>

<style>
  /* Sits in a line of text or a button as a letter would. */
  .svg-icon {
    display: inline-block;
    vertical-align: -0.2em;
    flex-shrink: 0;
  }
</style>
