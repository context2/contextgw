// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Phosphor icons under the names the pages use, duotone for places, fill for objects and plain for actions; size is set once here.
import type { IconBaseProps, IconType } from 'react-icons';
import {
  PiBuildingsDuotone,
  PiUserPlus,
  PiBell,
  PiBellSlashDuotone,
  PiCheckBold,
  PiChecks,
  PiExclamationMarkBold,
  PiInfoBold,
  PiTrashSimple,
  PiClipboardTextDuotone,
  PiCloudSlashDuotone,
  PiFilesDuotone,
  PiFolderOpenDuotone,
  PiGitBranchDuotone,
  PiGraphDuotone,
  PiArrowRight,
  PiArrowsLeftRight,
  PiStar,
  PiStarFill,
  PiLightning,
  PiLightningDuotone,
  PiMagnifyingGlassDuotone,
  PiPlugsConnectedDuotone,
  PiPulseDuotone,
  PiPuzzlePieceDuotone,
  PiRobotDuotone,
  PiShieldCheckDuotone,
  PiStackDuotone,
  PiStorefrontDuotone,
  PiUsersDuotone,
  PiArrowCounterClockwise,
  PiArrowDown,
  PiArrowSquareOut,
  PiArrowUp,
  PiArrowsClockwise,
  PiBracketsCurly,
  PiCamera,
  PiCaretDown,
  PiCaretRight,
  PiCaretLeft,
  PiCaretUp,
  PiCheck,
  PiCheckCircleDuotone,
  PiCopy,
  PiDotsSixVertical,
  PiEye,
  PiCornersOut,
  PiMinus,
  PiDownloadSimple,
  PiFileText,
  PiFolderSimple,
  PiFolderSimplePlus,
  PiInfoFill,
  PiWarningCircle,
  PiLink,
  PiList,
  PiMagnifyingGlass,
  PiPencilSimple,
  PiPlay,
  PiPlus,
  PiPushPin,
  PiPushPinSlash,
  PiSignOut,
  PiTrash,
  PiUploadSimple,
  PiX,
  PiXBold,
  PiXCircleDuotone,
  PiDatabaseFill,
  PiGlobeFill,
  PiKeyFill,
  PiLockFill,
  PiTreeStructureFill,
} from 'react-icons/pi';

const icon = (Phosphor: IconType) => {
  const Icon = ({ size = 18, ...rest }: IconBaseProps) => <Phosphor aria-hidden="true" focusable="false" size={size} {...rest} />;
  return Icon;
};

export const ArrowDown = icon(PiArrowDown);
export const Bell = icon(PiBell);
export const BellOff = icon(PiBellSlashDuotone);
export const MarkAllRead = icon(PiChecks);
export const CheckBold = icon(PiCheckBold);
export const XBold = icon(PiXBold);
export const ExclamationMark = icon(PiExclamationMarkBold);
export const InfoMark = icon(PiInfoBold);
export const ClearAll = icon(PiTrashSimple);
export const ArrowUp = icon(PiArrowUp);
export const Braces = icon(PiBracketsCurly);
export const Camera = icon(PiCamera);
export const Check = icon(PiCheck);
export const Pin = icon(PiPushPin);
export const PinOff = icon(PiPushPinSlash);
export const ChevronDown = icon(PiCaretDown);
export const ChevronRight = icon(PiCaretRight);
export const ChevronLeft = icon(PiCaretLeft);
export const ChevronUp = icon(PiCaretUp);
export const CircleCheck = icon(PiCheckCircleDuotone);
export const CircleX = icon(PiXCircleDuotone);
export const ArrowRight = icon(PiArrowRight);
export const ArrowsLeftRight = icon(PiArrowsLeftRight);
export const Star = icon(PiStar);
export const StarFilled = icon(PiStarFill);
export const Copy = icon(PiCopy);
export const Database = icon(PiDatabaseFill);
export const Download = icon(PiDownloadSimple);
export const Eye = icon(PiEye);
export const Fit = icon(PiCornersOut);
export const Minus = icon(PiMinus);
export const ExternalLink = icon(PiArrowSquareOut);
export const FileText = icon(PiFileText);
export const Folder = icon(PiFolderSimple);
export const FolderPlus = icon(PiFolderSimplePlus);
export const Globe = icon(PiGlobeFill);
export const GripVertical = icon(PiDotsSixVertical);
export const Info = icon(PiInfoFill);
export const AlertCircle = icon(PiWarningCircle);
export const Menu2 = icon(PiList);
export const KeyRound = icon(PiKeyFill);
export const Lightning = icon(PiLightning);
export const Link = icon(PiLink);
export const Lock = icon(PiLockFill);
export const LogOut = icon(PiSignOut);
export const Network = icon(PiTreeStructureFill);
export const Pencil = icon(PiPencilSimple);
export const Play = icon(PiPlay);
export const Plus = icon(PiPlus);
export const RefreshCw = icon(PiArrowsClockwise);
export const RotateCcw = icon(PiArrowCounterClockwise);
export const Search = icon(PiMagnifyingGlass);
export const Trash = icon(PiTrash);
export const Upload = icon(PiUploadSimple);
export const X = icon(PiX);
export const UserPlus = icon(PiUserPlus);

// The picture an empty state shows, by what is empty
export const EMPTY_ICON: Record<string, ReturnType<typeof icon>> = {
  agents: icon(PiRobotDuotone), audit: icon(PiClipboardTextDuotone), connectors: icon(PiPlugsConnectedDuotone),
  documents: icon(PiFilesDuotone), files: icon(PiFolderOpenDuotone), graph: icon(PiGraphDuotone),
  guardrails: icon(PiShieldCheckDuotone), marketplace: icon(PiStorefrontDuotone), modules: icon(PiPuzzlePieceDuotone),
  noMatches: icon(PiMagnifyingGlassDuotone), skills: icon(PiLightningDuotone), orgs: icon(PiBuildingsDuotone), search: icon(PiMagnifyingGlassDuotone), spaces: icon(PiStackDuotone),
  traces: icon(PiPulseDuotone), uploadsOff: icon(PiCloudSlashDuotone), users: icon(PiUsersDuotone),
  versions: icon(PiGitBranchDuotone),
};
