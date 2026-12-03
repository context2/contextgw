// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// Lucide icons under the names the pages use; size and stroke are set once here.
import * as L from 'lucide-react';
import type { LucideProps } from 'lucide-react';
import type { ComponentType } from 'react';

export type IconProps = LucideProps;

const icon = (Lucide: ComponentType<LucideProps>) => {
  const Icon = ({ size = 18, strokeWidth = 1.75, ...rest }: IconProps) => (
    <Lucide aria-hidden="true" focusable="false" size={size} strokeWidth={strokeWidth} {...rest} />
  );
  return Icon;
};

export const Activity = icon(L.Activity);
export const ArrowDownWideNarrow = icon(L.ArrowDownWideNarrow);
export const ArrowDown = icon(L.ArrowDown);
export const ArrowLeft = icon(L.ArrowLeft);
export const ArrowRight = icon(L.ArrowRight);
export const ArrowUp = icon(L.ArrowUp);
export const ArrowUpNarrowWide = icon(L.ArrowUpNarrowWide);
export const BadgeCheck = icon(L.BadgeCheck);
export const BookOpen = icon(L.BookOpen);
export const Bot = icon(L.Bot);
export const Boxes = icon(L.Boxes);
export const Braces = icon(L.Braces);
export const Brain = icon(L.Brain);
export const Camera = icon(L.Camera);
export const Check = icon(L.Check);
export const ChevronDown = icon(L.ChevronDown);
export const ChevronRight = icon(L.ChevronRight);
export const ChevronUp = icon(L.ChevronUp);
export const Circle = icon(L.Circle);
export const CircleCheck = icon(L.CircleCheck);
export const CircleX = icon(L.CircleX);
export const Copy = icon(L.Copy);
export const Database = icon(L.Database);
export const Download = icon(L.Download);
export const Ellipsis = icon(L.Ellipsis);
export const ExternalLink = icon(L.ExternalLink);
export const Eye = icon(L.Eye);
export const FileText = icon(L.FileText);
export const Fingerprint = icon(L.Fingerprint);
export const FlaskConical = icon(L.FlaskConical);
export const Folder = icon(L.Folder);
export const FolderPlus = icon(L.FolderPlus);
export const Gauge = icon(L.Gauge);
export const GitBranch = icon(L.GitBranch);
export const Globe = icon(L.Globe);
export const GripVertical = icon(L.GripVertical);
export const History = icon(L.History);
export const House = icon(L.House);
export const KeyRound = icon(L.KeyRound);
export const Languages = icon(L.Languages);
export const Layers = icon(L.Layers);
export const ListFilter = icon(L.ListFilter);
export const Lock = icon(L.Lock);
export const LogOut = icon(L.LogOut);
export const MessageSquare = icon(L.MessageSquare);
export const MonitorCog = icon(L.MonitorCog);
export const Moon = icon(L.Moon);
export const Network = icon(L.Network);
export const Package = icon(L.Package);
export const PanelLeftClose = icon(L.PanelLeftClose);
export const PanelLeftOpen = icon(L.PanelLeftOpen);
export const Pencil = icon(L.Pencil);
export const Play = icon(L.Play);
export const Plug = icon(L.Plug);
export const Plus = icon(L.Plus);
export const Radio = icon(L.Radio);
export const RefreshCw = icon(L.RefreshCw);
export const RotateCcw = icon(L.RotateCcw);
export const Scale = icon(L.Scale);
export const ScrollText = icon(L.ScrollText);
export const Search = icon(L.Search);
export const Settings = icon(L.Settings);
export const Sheet = icon(L.Sheet);
export const ShieldCheck = icon(L.ShieldCheck);
export const SlidersHorizontal = icon(L.SlidersHorizontal);
export const Sparkles = icon(L.Sparkles);
export const Store = icon(L.Store);
export const Sun = icon(L.Sun);
export const Trash = icon(L.Trash);
export const Upload = icon(L.Upload);
export const User = icon(L.User);
export const Users = icon(L.Users);
export const Wand = icon(L.Wand);
export const X = icon(L.X);
