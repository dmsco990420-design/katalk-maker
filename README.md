# 카톡제작

빛날희 카카오톡 테마를 템플릿으로 삼아, 사진과 색만 바꿔 나만의 카톡테마를 만드는 사이트예요.
서버 없이 브라우저에서 모든 작업을 해요. 그래서 Cloudflare Pages 같은 정적 호스팅에 그대로 올리면 돼요.

## 올리는 방법 (Cloudflare Pages)

1. Cloudflare 대시보드 › Workers & Pages › 만들기 › Pages › **에셋 업로드(Upload assets)**
2. 프로젝트 이름에 `katalk-maker`처럼 새 이름을 적어요. 주소는 `이름.pages.dev`가 돼요.
3. 이 폴더(`katalk-maker`)를 통째로 끌어다 놓고 배포해요.

GitHub 저장소에 올리고 Pages와 연결해도 돼요. 빌드 명령은 비워 두고, 출력 폴더는 `/`로 두면 돼요.

## 폴더 구성

```
index.html          화면
css/style.css       디자인
js/app.js           편집기 (템플릿 열기, 미리보기, 사진·색 바꾸기, 완성)
js/theme.js         KakaoTalkTheme.css 읽기·고치기, 항목 이름표
js/zip.js           zip 읽기·쓰기
js/imaging.js       사진 맞추기, PNG·나인패치
js/apk.js           갤럭시 APK 굽기 (그림 바꾸기, 패키지 이름 새로 정하기)
js/sign.js          APK 서명 (v2, ECDSA)
templates/index.json   템플릿 목록
templates/t01 …        템플릿마다 ios.ktheme, thumb.jpg (android.apk는 선택)
```

## 템플릿 그림과 가이드

템플릿 안의 그림은 모두 저작권 걱정이 없는 기본 그림이에요. 단색 배경, 직접 그린 기본 아이콘, 기본 둥근 말풍선으로 되어 있어요.
원래 테마에서는 **색, 글자 여백, 늘어나는 곳 값**만 가져왔어요.
말풍선의 원래 모양은 `templates/tXX/guides/`에 회색 실루엣으로만 남아 있어요.
이 실루엣은 편집 화면과 미리보기에만 보이고, 완성 파일에는 들어가지 않아요.

빛날희 테마(.ktheme)로 템플릿을 새로 만들 때는 `build_templates.py`를 쓰면 돼요. 이 스크립트가 위 규칙대로 그림을 바꾸고 가이드를 만들어요.

## 템플릿 추가하기

1. `templates/` 아래에 새 폴더를 만들어요. 예: `templates/t15/`
2. 그 안에 아이폰 테마 파일을 `ios.ktheme`라는 이름으로 넣어요.
3. 갤럭시 파일이 있으면 `android.apk`로 넣어요.
4. 목록 화면에 보일 그림을 `thumb.jpg`로 넣어요. 세로 1:2 비율이 잘 맞아요.
5. `templates/index.json`에 한 줄을 더해요.

```json
{ "id": "t15", "name": "테마 이름", "thumb": "templates/t15/thumb.jpg",
  "ios": "templates/t15/ios.ktheme", "android": "templates/t15/android.apk", "scale": 3 }
```

갤럭시 파일이 없으면 `"android": null`로 두면 돼요. 그러면 완성할 때 아이폰만 고를 수 있어요.

## 알아 둘 점

- **아이폰**: 템플릿 안의 그림 크기를 그대로 지켜요. 올린 사진은 그 크기에 맞춰 잘라 넣어요.
  테마 아이디(`-kakaotalk-theme-id`) 끝에는 이름과 만든 사람으로 만든 꼬리표(`.km…`)가 붙어요. 그래서 다른 테마를 덮어쓰지 않아요.
- **갤럭시**: 템플릿 APK에서 이름이 맞는 그림만 바꿔요(`js/apk.js`의 `ANDROID_MAP`).
  패키지 이름 끝부분은 새로 정해요. 그래서 템플릿 원본이나 다른 테마와 따로 설치돼요.
  서명 키는 처음 만들 때 그 브라우저에 저장되고, 이후에는 같은 키로 서명해요.
  색과 테마 이름은 아직 템플릿 그대로예요.
