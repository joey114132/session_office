# 세션이 하는 일의 분야 판정: 이름, 폴더, 사용자가 요청한 문장의 낱말로 고른다 (캐릭터 복장과 소품에 쓴다)
import re

FIELDS = ["robotics", "sign", "game", "web", "data", "trading", "writing", "video", "audio", "hardware", "art3d", "ops",
          "general"]

# 낱말이 여러 분야에 걸리면 점수가 높은 쪽, 같으면 이 표의 앞쪽이 이긴다
RULES = {
    "sign": r"수어|수화|sign language|\bksl\b|\basl\b|deux_sign|통역",
    "game": r"게임|\bgame|arcade|리듬|소개팅|rhythm|스테이지|플레이|phaser|godot",
    "trading": r"매매|quant|트레이딩|trading|alpaca|리밸런싱|주식|포트폴리오|toss_quant",
    "robotics": r"로봇|robot|thor|deux_leader|ros2?\b|mujoco|urdf|중력보상|impedance|임피던스|관절|gripper|teleop|j[1-7]\b|모터|servo",
    "hardware": r"3d ?print|프린터|cad\b|build123d|wearable|웨어러블|하우징|조이콘|pcb|펌웨어|firmware|톱니|기어",
    "video": r"영상|동영상|쇼츠|shorts|youtube|유튜브|comfyui|ffmpeg|렌더 영상|film|자막",
    "audio": r"소리|음성|\btts\b|\bstt\b|whisper|볼륨|volume|speaker|스피커|노래|음악|voice",
    "art3d": r"blender|블렌더|캐릭터|모델링|three\.?js|\bglb\b|texture|rigging|일러스트|figma|디자인",
    "web": r"website|웹사이트|웹 ?페이지|frontend|프론트|html|css|react|next\.?js|vercel|deploy|배포|landing|cli\b",
    "data": r"데이터셋|dataset|학습|training|모델 학습|pytorch|eval|벤치마크|통계|csv|분석|notebook",
    "writing": r"보고서|회의록|문서|pptx|슬라이드|위키|wiki|메뉴얼|readme|번역|글 ?쓰|노트|특허|블로그|강의|lesson|course",
    "ops": r"rsync|백업|backup|설치|install|ssh\b|tailscale|디스크|disk|마운트|systemd|cron|권한|로그인|migration|옮겨|파일들",
}
_RX = {k: re.compile(v, re.I) for k, v in RULES.items()}


def guess(name: str, cwd: str, prompts: list[str]) -> str:
    """Field of a session. The newest request counts most, the session name and folder next."""
    scores = dict.fromkeys(RULES, 0.0)
    texts = [(name or "", 2.0), (cwd or "", 1.0)] + [(p, 1.0 + (i + 1) / len(prompts)) for i, p in enumerate(prompts)]
    for text, weight in texts:
        for k, rx in _RX.items():
            scores[k] += weight * len(set(m.lower() for m in rx.findall(text)))
    best = max(RULES, key=lambda k: scores[k])
    return best if scores[best] > 0 else "general"
