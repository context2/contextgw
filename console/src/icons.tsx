// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// Phosphor icons under the names the pages use, duotone for places and plain for actions; size is set once here.
import type { IconBaseProps, IconType } from 'react-icons';
import {
  PiArrowCounterClockwise,
  PiArrowDown,
  PiArrowSquareOut,
  PiArrowUp,
  PiArrowsClockwise,
  PiBookOpenText,
  PiBracketsCurly,
  PiCamera,
  PiCaretDown,
  PiCaretLeft,
  PiCaretRight,
  PiCaretUp,
  PiCheck,
  PiCheckCircleDuotone,
  PiClockCounterClockwise,
  PiCopy,
  PiDotsSixVertical,
  PiDownloadSimple,
  PiFileText,
  PiFolderSimple,
  PiFolderSimplePlus,
  PiGearSixDuotone,
  PiGlobe,
  PiGraphDuotone,
  PiInfoFill,
  PiList,
  PiSidebarSimple,
  PiKeyDuotone,
  PiLockSimple,
  PiMagnifyingGlass,
  PiMoon,
  PiPackage,
  PiPencilSimple,
  PiPlay,
  PiPlugsConnectedDuotone,
  PiPlus,
  PiRobotDuotone,
  PiScrollDuotone,
  PiShieldCheckDuotone,
  PiSignOut,
  PiStackDuotone,
  PiStorefrontDuotone,
  PiSun,
  PiTableDuotone,
  PiTrash,
  PiUploadSimple,
  PiX,
  PiXCircleDuotone,
} from 'react-icons/pi';

const icon = (Phosphor: IconType) => {
  const Icon = ({ size = 18, ...rest }: IconBaseProps) => <Phosphor aria-hidden="true" focusable="false" size={size} {...rest} />;
  return Icon;
};

export const ArrowDown = icon(PiArrowDown);
export const ArrowUp = icon(PiArrowUp);
export const BookOpen = icon(PiBookOpenText);
export const Bot = icon(PiRobotDuotone);
export const Braces = icon(PiBracketsCurly);
export const Camera = icon(PiCamera);
export const Check = icon(PiCheck);
export const ChevronDown = icon(PiCaretDown);
export const ChevronLeft = icon(PiCaretLeft);
export const ChevronRight = icon(PiCaretRight);
export const ChevronUp = icon(PiCaretUp);
export const CircleCheck = icon(PiCheckCircleDuotone);
export const CircleX = icon(PiXCircleDuotone);
export const Copy = icon(PiCopy);
export const Database = icon(PiStackDuotone);
export const Download = icon(PiDownloadSimple);
export const ExternalLink = icon(PiArrowSquareOut);
export const FileText = icon(PiFileText);
export const Folder = icon(PiFolderSimple);
export const FolderPlus = icon(PiFolderSimplePlus);
export const Globe = icon(PiGlobe);
export const GripVertical = icon(PiDotsSixVertical);
export const History = icon(PiClockCounterClockwise);
export const Info = icon(PiInfoFill);
export const Menu2 = icon(PiList);
export const PanelLeftClose = icon(PiSidebarSimple);
export const KeyRound = icon(PiKeyDuotone);
export const Lock = icon(PiLockSimple);
export const LogOut = icon(PiSignOut);
export const Moon = icon(PiMoon);
export const Network = icon(PiGraphDuotone);
export const Package = icon(PiPackage);
export const Pencil = icon(PiPencilSimple);
export const Play = icon(PiPlay);
export const Plug = icon(PiPlugsConnectedDuotone);
export const Plus = icon(PiPlus);
export const RefreshCw = icon(PiArrowsClockwise);
export const RotateCcw = icon(PiArrowCounterClockwise);
export const ScrollText = icon(PiScrollDuotone);
export const Search = icon(PiMagnifyingGlass);
export const Settings = icon(PiGearSixDuotone);
export const Sheet = icon(PiTableDuotone);
export const ShieldCheck = icon(PiShieldCheckDuotone);
export const Store = icon(PiStorefrontDuotone);
export const Sun = icon(PiSun);
export const Trash = icon(PiTrash);
export const Upload = icon(PiUploadSimple);
export const X = icon(PiX);
