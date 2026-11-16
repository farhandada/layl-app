"""
Builds the clips `pnpm test:detect-clips` runs on: recitation whose surah and
ayah range are known, because mp3quran publishes when each ayah starts and
ends in its own recordings.

    python3 scripts/build-detect-clips.py <dir>

Draws 26 Hafs reads at random from every read that has published timings, plus
Abdul Basit's mujawwad, and cuts three clips from each: a random surah, a
random starting ayah, and a length from 25 seconds to five minutes — the
shapes a link or an upload actually arrives in. The draw is seeded, so two
runs build the same set.

Each clip is written twice. The second copy is the first one played in a room
and recorded on a phone, near enough: echo, a telephone's bandwidth, hiss, and
a 32kbps round trip. It is a stand-in and should be read as one — real phone
captures are harder than this in ways a filter does not reproduce.

Nothing here is checked in but the script. The audio is the reciters' and the
publisher's, ~500MB of it, and the set is rebuilt in a few minutes.
"""
import json, random, subprocess, urllib.request, os, sys

if len(sys.argv) != 2:
    sys.exit("usage: python3 scripts/build-detect-clips.py <dir>")
S = os.path.abspath(sys.argv[1])
os.makedirs(f"{S}/src", exist_ok=True)
os.makedirs(f"{S}/clips", exist_ok=True)
random.seed(20261115)
UA = {"User-Agent": "Mozilla/5.0"}
def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()
reads = json.loads(get("https://www.mp3quran.net/api/v3/ayat_timing/reads"))
hafs = [r for r in reads if "حفص" in r["rewaya"]]
print(len(reads), "timed reads,", len(hafs), "hafs", file=sys.stderr)
chosen = random.sample(hafs, 26)
ids = {r["id"] for r in chosen}
for r in reads:
    if r["id"] == 51 and 51 not in ids: chosen.append(r)   # Abdul Basit mujawwad
TARGETS = [25, 45, 60, 90, 150, 300]
clips = []
for r in chosen:
    made = 0; tries = 0
    while made < 3 and tries < 12:
        tries += 1
        surah = random.randint(1, 114)
        try:
            t = json.loads(get(f"https://www.mp3quran.net/api/v3/ayat_timing?surah={surah}&read={r['id']}"))
        except Exception as e:
            continue
        t = [x for x in t if x["end_time"] > x["start_time"]]
        ay = [x for x in t if x["ayah"] >= 1]
        if len(ay) < 3 or t[-1]["end_time"] > 2700_000: continue
        src = f"{S}/src/{r['id']}_{surah:03d}.mp3"
        if not os.path.exists(src):
            try: open(src, "wb").write(get(f"{r['folder_url']}{surah:03d}.mp3"))
            except Exception as e: continue
        dur = float(subprocess.check_output(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",src]).decode().strip())
        if t[-1]["end_time"]/1000 > dur + 1 or dur - t[-1]["end_time"]/1000 > 40: continue   # timings are for another recording
        target = random.choice(TARGETS)
        i = random.randrange(len(ay))
        j = i
        while j + 1 < len(ay) and (ay[j]["end_time"] - ay[i]["start_time"]) / 1000 < target: j += 1
        start = ay[i]["start_time"] / 1000
        if ay[i]["ayah"] == 1 and random.random() < 0.5: start = 0.0
        end = ay[j]["end_time"] / 1000
        if end - start < 8: continue
        cid = f"{r['id']}_{surah:03d}_{ay[i]['ayah']}-{ay[j]['ayah']}"
        out = f"{S}/clips/{cid}.wav"
        subprocess.check_call(["ffmpeg","-y","-loglevel","error","-i",src,"-ss",f"{start:.3f}","-to",f"{end:.3f}","-ar","16000","-ac","1","-c:a","pcm_s16le",out])
        # A phone held up in a room: echo, a narrow band, hiss, then a low-bitrate round trip.
        deg = f"{S}/clips/{cid}.phone.wav"
        subprocess.check_call(["ffmpeg","-y","-loglevel","error","-i",out,"-f","lavfi","-i","anoisesrc=color=pink:amplitude=0.02","-filter_complex",
            "[0:a]aecho=0.8:0.7:70|140:0.45|0.3,highpass=f=250,lowpass=f=3400[a];[a][1:a]amix=inputs=2:duration=first:normalize=0[m]","-map","[m]","-ar","16000","-ac","1","-c:a","libmp3lame","-b:a","32k",f"{S}/clips/{cid}.tmp.mp3"])
        subprocess.check_call(["ffmpeg","-y","-loglevel","error","-i",f"{S}/clips/{cid}.tmp.mp3","-ar","16000","-ac","1","-c:a","pcm_s16le",deg])
        os.remove(f"{S}/clips/{cid}.tmp.mp3")
        clips.append({"id": cid, "read": r["id"], "reciter": r["name"], "surah": surah, "ayahStart": ay[i]["ayah"], "ayahEnd": ay[j]["ayah"], "seconds": round(end-start,1), "fromZero": start == 0.0, "surahAyat": len(ay)})
        made += 1
        print(cid, round(end-start), file=sys.stderr)
json.dump(clips, open(f"{S}/clips.json","w"), ensure_ascii=False, indent=1)
print(len(clips), "clips", sum(c["seconds"] for c in clips)/60, "minutes")
