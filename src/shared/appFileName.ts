const INVALID_CHARACTERS = /[<>:"/\\|?*\u0000-\u001f]/g;

export function appFileName(publisher: string, name: string, version: string): string {
    return `${cleanPart(publisher)}_${cleanPart(name)}_${cleanPart(version)}.app`;
}

function cleanPart(part: string): string {
    return part.replace(INVALID_CHARACTERS, '_').trim().replace(/[. ]+$/, '');
}
