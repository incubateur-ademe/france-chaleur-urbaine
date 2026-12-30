import type { RouterOutput } from '@/modules/trpc/client';
export type ManagerDemand = RouterOutput['demands']['gestionnaire']['list'][number];
export type AdminDemand = RouterOutput['demands']['admin']['list']['items'][number];
export type Row = ManagerDemand | AdminDemand;
