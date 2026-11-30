// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  IconApps, IconArchive, IconArrowFall, IconArrowLeft, IconArrowRight, IconArrowRise, IconBook, IconBranch, IconBrush, IconBulb, IconCamera, IconCheck,
  IconCheckCircle, IconCheckCircleFill, IconClose, IconCloseCircle, IconCode, IconCodeSandbox, IconCommon, IconCopy,
  IconDashboard, IconDelete, IconDesktop, IconDown, IconDownload, IconDragDotVertical, IconEdit, IconExperiment, IconEye,
  IconFile, IconFilter, IconFolder, IconFolderAdd, IconHistory, IconHome, IconIdcard, IconLanguage, IconLaunch,
  IconLayout, IconLink, IconList, IconLiveBroadcast, IconLock, IconMenuFold, IconMenuUnfold, IconMessage, IconMindMapping, IconMore,
  IconMoonFill, IconPlayArrow, IconPlus, IconPoweroff, IconPublic, IconRecord, IconRefresh, IconRight, IconRobot, IconSafe,
  IconScan, IconSearch, IconSettings, IconSortAscending, IconSortDescending, IconStamp, IconStar, IconStorage, IconSunFill,
  IconThunderbolt, IconTool, IconUndo, IconUp, IconUpload, IconUser, IconUserGroup,
} from '@arco-design/web-react/icon';
import type { CSSProperties, ComponentType, SVGProps } from 'react';

export type IconProps = Omit<SVGProps<SVGSVGElement>, 'ref'> & { size?: number | string; style?: CSSProperties };
type ArcoIcon = ComponentType<Omit<SVGProps<SVGSVGElement>, 'ref'> & { style?: CSSProperties }>;

const icon = (Arco: ArcoIcon) => {
  const Icon = ({ size = 24, style, ...rest }: IconProps) => (
    <Arco aria-hidden="true" focusable="false" {...rest} style={{ fontSize: size, flexShrink: 0, ...style }} />
  );
  return Icon;
};

export const Activity = icon(IconThunderbolt);
export const ArrowDownWideNarrow = icon(IconSortDescending);
export const ArrowDown = icon(IconArrowFall);
export const ArrowLeft = icon(IconArrowLeft);
export const ArrowRight = icon(IconArrowRight);
export const ArrowUp = icon(IconArrowRise);
export const ArrowUpNarrowWide = icon(IconSortAscending);
export const BadgeCheck = icon(IconCheckCircleFill);
export const BookOpen = icon(IconBook);
export const Bot = icon(IconRobot);
export const Boxes = icon(IconCodeSandbox);
export const Braces = icon(IconCode);
export const Brain = icon(IconBulb);
export const Camera = icon(IconCamera);
export const Check = icon(IconCheck);
export const ChevronDown = icon(IconDown);
export const ChevronRight = icon(IconRight);
export const ChevronUp = icon(IconUp);
export const Circle = icon(IconRecord);
export const CircleCheck = icon(IconCheckCircle);
export const CircleX = icon(IconCloseCircle);
export const Copy = icon(IconCopy);
export const Database = icon(IconStorage);
export const Download = icon(IconDownload);
export const Ellipsis = icon(IconMore);
export const ExternalLink = icon(IconLaunch);
export const Eye = icon(IconEye);
export const FileText = icon(IconFile);
export const Fingerprint = icon(IconScan);
export const FlaskConical = icon(IconExperiment);
export const Folder = icon(IconFolder);
export const FolderPlus = icon(IconFolderAdd);
export const Gauge = icon(IconDashboard);
export const GitBranch = icon(IconBranch);
export const Globe = icon(IconPublic);
export const GripVertical = icon(IconDragDotVertical);
export const History = icon(IconHistory);
export const House = icon(IconHome);
export const KeyRound = icon(IconIdcard);
export const Languages = icon(IconLanguage);
export const Layers = icon(IconCommon);
export const ListFilter = icon(IconFilter);
export const Lock = icon(IconLock);
export const LogOut = icon(IconPoweroff);
export const MessageSquare = icon(IconMessage);
export const MonitorCog = icon(IconDesktop);
export const Moon = icon(IconMoonFill);
export const Network = icon(IconMindMapping);
export const Package = icon(IconArchive);
export const PanelLeftClose = icon(IconMenuFold);
export const PanelLeftOpen = icon(IconMenuUnfold);
export const Pencil = icon(IconEdit);
export const Play = icon(IconPlayArrow);
export const Plug = icon(IconLink);
export const Plus = icon(IconPlus);
export const Radio = icon(IconLiveBroadcast);
export const RefreshCw = icon(IconRefresh);
export const RotateCcw = icon(IconUndo);
export const Scale = icon(IconStamp);
export const ScrollText = icon(IconList);
export const Search = icon(IconSearch);
export const Settings = icon(IconSettings);
export const Sheet = icon(IconLayout);
export const ShieldCheck = icon(IconSafe);
export const SlidersHorizontal = icon(IconTool);
export const Sparkles = icon(IconStar);
export const Store = icon(IconApps);
export const Sun = icon(IconSunFill);
export const Trash = icon(IconDelete);
export const Upload = icon(IconUpload);
export const User = icon(IconUser);
export const Users = icon(IconUserGroup);
export const Wand = icon(IconBrush);
export const X = icon(IconClose);
