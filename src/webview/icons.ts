import add from '@vscode/codicons/src/icons/add.svg?raw';
import arrowDown from '@vscode/codicons/src/icons/arrow-down.svg?raw';
import arrowLeft from '@vscode/codicons/src/icons/arrow-left.svg?raw';
import arrowUp from '@vscode/codicons/src/icons/arrow-up.svg?raw';
import check from '@vscode/codicons/src/icons/check.svg?raw';
import chevronDown from '@vscode/codicons/src/icons/chevron-down.svg?raw';
import chevronRight from '@vscode/codicons/src/icons/chevron-right.svg?raw';
import close from '@vscode/codicons/src/icons/close.svg?raw';
import cloudDownload from '@vscode/codicons/src/icons/cloud-download.svg?raw';
import copy from '@vscode/codicons/src/icons/copy.svg?raw';
import error from '@vscode/codicons/src/icons/error.svg?raw';
import fileCode from '@vscode/codicons/src/icons/file-code.svg?raw';
import filter from '@vscode/codicons/src/icons/filter.svg?raw';
import folderOpened from '@vscode/codicons/src/icons/folder-opened.svg?raw';
import info from '@vscode/codicons/src/icons/info.svg?raw';
import linkExternal from '@vscode/codicons/src/icons/link-external.svg?raw';
import loading from '@vscode/codicons/src/icons/loading.svg?raw';
import lock from '@vscode/codicons/src/icons/lock.svg?raw';
import packageIcon from '@vscode/codicons/src/icons/package.svg?raw';
import refresh from '@vscode/codicons/src/icons/refresh.svg?raw';
import search from '@vscode/codicons/src/icons/search.svg?raw';
import settingsGear from '@vscode/codicons/src/icons/settings-gear.svg?raw';
import trash from '@vscode/codicons/src/icons/trash.svg?raw';
import warning from '@vscode/codicons/src/icons/warning.svg?raw';

export const Icon = {
    add,
    arrowDown,
    arrowLeft,
    arrowUp,
    check,
    chevronDown,
    chevronRight,
    close,
    cloudDownload,
    copy,
    error,
    fileCode,
    filter,
    folderOpened,
    info,
    linkExternal,
    loading,
    lock,
    package: packageIcon,
    refresh,
    search,
    settingsGear,
    trash,
    warning,
} as const;
export type Icon = typeof Icon[keyof typeof Icon];
