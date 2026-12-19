# session_office

내 컴퓨터에서 돌고 있는 Claude Code 세션들을 폰에서 한눈에 보고 답장하는 웹 페이지입니다.
세션마다 사무실 책상에 앉은 캐릭터 하나로 보입니다. 일이 끝난 세션은 손을 들고 "!"를 띄우고,
질문을 기다리는 세션은 "?"와 질문 내용을 띄웁니다. 캐릭터를 누르면 그 세션과 채팅할 수 있습니다.

세션 상태는 [herdr](https://github.com/herdrdev/herdr)에서 읽고, 폰에서는 [Tailscale](https://tailscale.com) 주소로만 열립니다.

## 필요한 것

- Linux 컴퓨터 한 대 (Ubuntu 24.04 에서 씁니다)
- Python 3.12 이상. 표준 라이브러리만 쓰므로 `pip install` 은 필요 없습니다.
- herdr (세션을 띄우는 터미널 관리자)
- Tailscale (컴퓨터와 폰을 잇는 사설망)
- Claude Code (`claude` 명령). Codex 세션도 보이지만 채팅 화면은 Claude 기준입니다.

## 1. herdr 설치와 사용

herdr 는 AI 코딩 에이전트용 터미널 작업 공간입니다. 이 페이지는 herdr 안에서 띄운 세션만 봅니다.

```bash
curl -fsSL https://herdr.dev/install.sh | sh
herdr --version
```

설치 방법은 herdr README 의 install 절을 옮긴 것입니다. `brew install herdr` 도 됩니다.

작업할 폴더에서 herdr 를 열고, 그 안의 창(pane)에서 평소처럼 Claude Code 를 띄웁니다.

```bash
cd ~/my-project
herdr
# herdr 창 안에서
claude
```

herdr 서버가 세션을 들고 있으므로 herdr 창을 닫아도 세션은 계속 돕니다. 상태는 `herdr status` 로 봅니다.
페이지가 인식하는지는 `herdr agent list` 에 세션이 나오는지로 확인합니다.

페이지에서 새 세션을 만들면 herdr 탭 하나에 창을 4개까지 나눠 넣습니다.

## 2. Tailscale 설치와 연결

서버는 Tailscale 주소에서만 열립니다. 공용 네트워크 주소로는 일부러 열지 않습니다.

컴퓨터에서 설치하고 로그인합니다.

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
tailscale ip -4      # 100.x.y.z 주소가 나오면 연결된 것입니다
```

폰에는 앱 스토어에서 Tailscale 앱을 받아 **컴퓨터와 같은 계정으로** 로그인합니다.
두 기기가 Tailscale 관리 화면(admin console)의 Machines 목록에 함께 보이면 준비된 것입니다.

**보안 주의.** 이 페이지에는 비밀번호가 없습니다. 같은 tailnet 에 있는 기기는 누구나 페이지를 열고 세션에 프롬프트를
보낼 수 있습니다. 세션이 권한 확인 없이 돈다면 그것은 그 컴퓨터의 원격 셸과 같습니다.
그래서 **tailnet 은 혼자 쓰는 계정으로 두고, 남과 공유하지 마세요.** 동료도 각자 자기 컴퓨터와 자기 tailnet 에서 따로 띄웁니다.
다른 웹사이트가 브라우저를 통해 요청을 보내는 것은 Host 검사와 `X-Office` 헤더로 막습니다.

## 3. 실행

```bash
git clone <이 저장소 주소> ~/session_office
cd ~/session_office
python3 -m office.server
./link.sh            # 폰에서 열 주소를 출력합니다 (예: http://100.x.y.z:8780/)
```

폰 브라우저에서 그 주소를 열면 됩니다. 포트는 8780 입니다.

로그인할 때 자동으로 켜지게 하려면 systemd 사용자 서비스로 등록합니다.
`session-office.service` 는 저장소가 `~/session_office` 에 있다고 가정합니다. 다른 곳이면 `WorkingDirectory` 를 고칩니다.

```bash
mkdir -p ~/.config/systemd/user
cp session-office.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now session-office
systemctl --user status session-office
loginctl enable-linger "$USER"   # 로그아웃해도 계속 돌게 하려면
```

## 4. 쓰는 법

- 캐릭터나 아래쪽 카드를 누르면 그 세션의 채팅이 열립니다. 보낸 글은 그 창에 직접 친 것처럼 들어갑니다.
- 질문 창(선택지)이 떠 있으면 채팅에 버튼으로 나오고, 누르면 답이 들어갑니다.
- 캐릭터를 0.5초 누른 채 아래 휴지통으로 끌면 세션을 닫습니다.
- 채팅 위 메뉴에서 새 세션 만들기와 지난 세션 이어 하기가 됩니다. 폴더는 홈 폴더 아래여야 합니다.
- 클립 버튼으로 사진, 영상, PDF 를 붙이면 `uploads/` 에 저장되고 그 경로가 프롬프트 앞에 붙습니다.

### Claude 계정 여러 개 (선택)

계정을 둘 이상 쓰면 페이지에서 바꿀 수 있습니다. 로그인 정보는 `~/.config/session_office/accounts/` 에만 저장되고
브라우저로는 이메일만 갑니다.

```bash
./account.sh save        # 지금 로그인된 계정을 저장
./account.sh add         # 다른 계정으로 로그인해서 저장
./account.sh list
```

## 개발

```bash
python3 -m unittest discover -s tests -v
for f in static/app/*.js; do node --input-type=module --check < "$f"; done
```

- `office/state.py` 화면 글자에서 세션 상태를 읽는 순수 함수 (테스트 대상)
- `office/herdr.py` herdr CLI 호출
- `office/server.py` 표준 라이브러리 HTTP 서버
- `static/` 화면 전체. 빌드 단계가 없습니다. 3D 는 `static/vendor/` 의 three.js 를 씁니다.

캐릭터는 직접 디자인한 네 종류(포켓봇, 버섯돌이, 몽글양, 꼬미용)이고 `static/models/worker.glb` 에 미리 구워져 있습니다.

## 라이선스

- three.js: MIT (`static/vendor/THREE-LICENSE.txt`)
- Pretendard 글꼴: SIL Open Font License (`static/fonts/LICENSE.txt`)
