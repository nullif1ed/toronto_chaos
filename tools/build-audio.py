#!/usr/bin/env python3
"""Downloads CC0 recordings from Freesound and cuts them into assets/audio/.

Needs ffmpeg on the PATH (or `pip install imageio-ffmpeg`).
"""
import html, pathlib, re, shutil, subprocess, urllib.parse, urllib.request

OUT = pathlib.Path(__file__).resolve().parent.parent / 'assets' / 'audio'
CACHE = pathlib.Path(__file__).resolve().parent / '.cache' / 'audio'

# name: (freesound id, search that finds it, start seconds, length, loop?)
CLIPS = {
    'diesel_idle': (128160, 'diesel truck idle', 3, 7, True),
    'diesel_load': (405086, 'tank engine', 20, 8, True),
    'tank_drive': (187676, 'tank engine', 0, 5.69, True),
    'tank_idle': (572294, 'tank engine', 23, 8, True),
    'tracks': (121531, 'tank tracks', 1, 7, True),
    'turbine': (542582, 'tank engine', 14, 5, True),
    'rotor': (854493, 'helicopter hover', 0, 2.61, True),
    'minigun': (165042, 'machine gun burst', 8, 3, True),
    'siren': (746302, 'police siren', 0, 15, True),
    'cannon': (127845, 'tank cannon', 0, 3.4, False),
    'auto': (854186, 'tank cannon', 0.52, 0.8, False),
    'hmg': (239138, 'machine gun burst', 0, 0.32, False),
    'mg': (482122, 'machine gun burst', 1.17, 0.3, False),
    'thump': (854478, 'artillery gun shot', 0, 1.3, False),
    'rocket': (854476, 'rocket launch whoosh', 0, 2.2, False),
    'missile': (521377, 'missile launch', 0, 1.4, False),
    'boom': (182429, 'artillery gun shot', 0, 3, False),
    'boom_big': (231765, 'tank cannon', 0, 4.5, False),
    'collapse': (712918, 'building demolition collapse', 0, 3, False),
    'crash': (237375, 'car crash metal impact', 0.3, 1.9, False),
    'crunch': (332056, 'car crash metal impact', 0, 0.31, False),
    'glass': (221528, 'glass shatter', 0.32, 1.5, False),
}


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=120).read()


def main():
    ffmpeg = shutil.which('ffmpeg')
    if not ffmpeg:
        import imageio_ffmpeg
        ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    OUT.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    pages, credits = {}, []
    for name, (sid, query, start, length, loop) in CLIPS.items():
        if query not in pages:
            q = urllib.parse.urlencode({'q': query, 'f': 'license:"Creative Commons 0"'})
            pages[query] = get(f'https://freesound.org/search/?{q}').decode()
        block = next(b for b in pages[query].split('data-sound-id="')[1:] if b.startswith(f'{sid}"'))
        url = re.search('data-mp3="([^"]+)"', block).group(1).replace('-lq', '-hq')
        title = html.unescape(re.search('data-title="([^"]*)"', block).group(1))
        source = CACHE / f'{sid}.mp3'
        if not source.exists():
            source.write_bytes(get(url))
        fade = [] if loop else ['-af', f'afade=t=out:st={length * 0.65:.3f}:d={length * 0.35:.3f}']
        subprocess.run([ffmpeg, '-v', 'error', '-y', '-ss', str(start), '-t', str(length), '-i', str(source), *fade,
                        '-ac', '1', '-ar', '44100', '-b:a', '96k', str(OUT / f'{name}.mp3')], check=True)
        credits.append(f'- `{name}.mp3`: "{title}", https://freesound.org/s/{sid}/')
        print(name, title)
    (OUT / 'CREDITS.md').write_text('# Sound credits\n\nRecordings from Freesound, all released CC0 1.0. Trimmed for the game.\n\n' + '\n'.join(credits) + '\n')


if __name__ == '__main__':
    main()
