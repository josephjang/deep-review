# 보고서: `deep-review publish` 리뷰의 가독성과 노이즈 분석 (PR 작성자 및 대응자 관점)

이 문서는 [`2026-12-14-publish-review-readability.md`](2026-12-14-publish-review-readability.md)를 한국어로 옮긴 것입니다. 두 문서가 다를 때는 영어 문서가 기준입니다.

이 보고서는 2026-12-14에 커밋 `b48fa11b` 시점에서 작성했습니다. `deep-review publish`가 GitHub Pull Request에 게시하는 리뷰 본문과 인라인 코멘트를, PR 리뷰를 읽고 코드를 수정하거나 결정하고 대화를 해결(Resolve)해야 하는 작성자 및 대응자의 관점에서 분석합니다.

이 보고서는 기존 구현을 전제로 부분 수정안을 나열하는 대신, 먼저 PR 작성자와 대응자가 GitHub에서 리뷰를 소비하는 순서를 원점에서 정의하고, 그 기준에 비추어 현재 출력물의 정확성 결함, 정보 위계 문제, 노이즈 요인, GitHub 인터랙션 마찰, 한국어 및 영어 문구 문제를 해부합니다. 세 차례의 독립된 관점 분석(정보 위계 및 코드 정독, 실제 게시 리뷰 실측, 렌더러 실행 및 상태 전이 재현)을 교차 검토해 하나로 통합했으며, 개별 작업 메모는 저장소 밖에 두고 이 보고서가 근거로 삼는 수치와 코드 위치는 모두 공개된 저장소와 PR에서 직접 확인할 수 있습니다.

이 보고서는 구현을 바꾸지 않습니다. 각 문제에 대해 현재 설계가 의도한 바를 먼저 밝힌 뒤, 정확성 결함과 설계 긴장을 구분하고, 단계별 개선안과 트레이드오프 조율 방안을 제안합니다.

## 요약

- **리뷰 본문의 첫 화면에 판정이 없고, 대응자가 해야 할 일이 너무 깊은 곳에 있습니다.** 이 저장소에 실제로 게시된 리뷰 5건(#140, #144, #149, #150, #156)에서 "What needs a person"은 본문의 11,289자에서 16,200자 뒤, 주요 지적 목록("The major findings")은 27,311자에서 33,746자 뒤에 시작합니다. 작성자는 이미 아는 변경 설명과 위험 등급 설명, 그리고 매 리뷰마다 동일한 약 2,300자의 진행 방식 설명을 지나쳐야 비로소 할 일에 도달합니다.
- **인라인 스레드의 90%는 사람에게 요구하는 행동이 없는 minor 수정인데, 모든 스레드가 같은 무게와 길이로 게시됩니다.** 실제 인라인 코멘트 102개 중 92개(90.2%)가 minor이며, 코멘트 1개 평균은 3,234자에서 4,320자(보이는 영역만 1,546자에서 1,889자)입니다. 첫 줄은 `**Finding N**`뿐이어서 유형과 심각도를 보려면 세 번째 단락까지 읽어야 하고, 핵심 행동 문장은 평균 945자에서 1,117자 뒤에 나옵니다.
- **사후 판단이나 답변이 기록된 실행에서는 같은 리뷰 안에서 상반된 행동 안내가 나타납니다.** 사람이 결함 발생 시점(`origin`)을 정정하면 승인 판단은 최신 요구(`current`)를, 요약과 영역과 배치는 최초 결정(`decided`)을 읽어, "승인하지 않음: 수정 1건" 바로 아래에 "바꿀 것이 없음"이 동시에 출력되고 해당 1건은 접힌 후속 목록에 숨습니다. 답변이 끝난 규칙 예외 코멘트에도 수락 및 거부 명령이 남고, minor 집계에도 `Need a person`으로 계속 표시됩니다.
- **매 리뷰마다 반복되는 정적 해설이 큰 노이즈를 만들고, 그 일부는 리뷰에 등장하지도 않는 용어를 설명합니다.** `How the review worked`는 7노드 세로 Mermaid 흐름도와 긴 용어 사전을 매번 펼쳐서 보여 주며, 그중 `severityValues`는 `effect`, `reach`, `recovery`의 세 값을 약 600자 설명하지만 정작 PR 리뷰에는 이 값들이 담긴 `finding.reason`이 출력되지 않습니다.
- **GitHub 인터랙션에서 탐색과 종료 경로가 끊겨 있습니다.** 본문의 `Finding N` 링크는 스레드가 아니라 정적 코드 blob(`/blob/<head>/...`)으로 이동해 PR 화면을 벗어나게 합니다. 실제 스레드 102개 중 해결(Resolved)된 것은 0개, 답글이 달린 것도 0개이며, 75개가 푸시 뒤 Outdated 상태로 남았습니다. `review.approval = "minor-ok"`로 승인하면서도 minor 인라인 스레드를 그대로 생성해, 대화 해결을 요구하는 저장소에서는 승인된 PR이 minor 스레드 때문에 머지 차단됩니다.
- **60,000자 길이 한도에 걸릴 때 감사용 자료보다 색인이 먼저 탈락합니다.** 실제 5건 중 2건(#140, #156)에서 minor 색인 표가 가장 먼저 빠졌고, 같은 본문에 접힌 "그대로 둔 지적 사항"(최대 19,765자, 본문의 33.4%)과 반박된 후보 23건, 고정 진행 방식 설명(2,317자 이상)은 그대로 남았습니다.
- **가장 효과적인 개선은 세 단계로 나뉩니다.** 먼저 시점 모순, 답변 완료 항목 재노출, `Status` 3중 의미, 한국어 시제 오류(`결정: 고침`), 유령 용어집 같은 정확성 결함을 고칩니다(Track 0). 다음으로 본문 최상단 상태 표, 축약된 변경 핵심, 정적 해설의 하단 통합 접힘, 1줄 헤더와 요구 행동 줄을 갖춘 인라인 코멘트, 절단 순서 조정을 적용합니다(Track 1). 마지막으로 프롬프트 분량 가이드, minor 스레드 정책, 스레드 직접 링크와 수명 주기를 별도 제안으로 확장합니다(Track 2).

## 자료와 방법

### 출처

- 렌더러와 단어 표, 배치, 길이 절단, 마크다운 유틸리티: `src/review/pull-request-form.ts`, `src/review/pull-request-words.ts`, `src/review/pull-request-view.ts`, `src/review/pull-request-fit.ts`, `src/review/markdown.ts`, `src/review/approval.ts`, `src/review/publish.ts`, `src/github/pull-request.ts`.
- 작성 모델 프롬프트와 작업 빌더: `roles/fragments/writer-brief.md`, `roles/fragments/writer-explanation.md`, `src/review/writer-task.ts`.
- 테스트와 렌더 도우미: `test/review/pull-request-form.test.ts`, `test/review/pull-request-approval.test.ts`, `test/review/pull-request-responses.test.ts`, `test/helpers/pull-request-review.ts`.
- 비전 노트와 관련 제안서: [`2026-11-05-vision.md`](../2026-11-05-vision.md), [`2026-11-05-review-written-and-read.md`](2026-11-05-review-written-and-read.md), [`2026-11-01-review-on-the-pull-request.requirements.md`](../changes/2026-11-01-review-on-the-pull-request.requirements.md), [`2026-11-04-review-that-reads-as-a-report.requirements.md`](../changes/2026-11-04-review-that-reads-as-a-report.requirements.md), [`2026-11-09-core-of-the-change-on-the-pull-request.requirements.md`](../changes/2026-11-09-core-of-the-change-on-the-pull-request.requirements.md), [`2026-11-12-review-in-the-writers-words.requirements.md`](../changes/2026-11-12-review-in-the-writers-words.requirements.md), [`2026-11-14-review-that-always-posts.requirements.md`](../changes/2026-11-14-review-that-always-posts.requirements.md), [`2026-12-03-risk-of-a-change.requirements.md`](../changes/2026-12-03-risk-of-a-change.requirements.md), [`2026-12-04-review-that-approves.requirements.md`](../changes/2026-12-04-review-that-approves.requirements.md), [`2026-12-06-what-a-review-asks.requirements.md`](../changes/2026-12-06-what-a-review-asks.requirements.md).
- 이 저장소에 실제로 게시된 deep-review 리뷰 5건: PR #140, #144, #149, #150, #156의 본문 5개, 인라인 코멘트 102개, GraphQL `reviewThreads` 상태.

### 실제 게시 리뷰 5건의 측정값

실제 PR 5건은 모두 영어 리뷰이고 `COMMENTED` 상태로 게시되었으며, 모두 머지되었습니다.

| PR | 본문 글자 수 | 인라인 코멘트 수 | 코멘트 평균 글자 수 | 본문과 코멘트 합계 | "What needs a person" 시작 위치 | 본문 중 접힌 비율 | 본문 중 URL 비중 | minor 표 탈락 여부 |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| #156 | 56,065 | 34 | 3,234 | 166,012 | 16,200 | 52% | 17% | 예 |
| #150 | 49,118 | 21 | 3,373 | 119,958 | 15,348 | 61% | 19% | 아니오 |
| #149 | 43,579 | 6 | 4,320 | 69,499 | 15,627 | 59% | 16% | 아니오 |
| #144 | 51,117 | 16 | 3,794 | 111,819 | 14,286 | 64% | 17% | 아니오 |
| #140 | 59,115 | 25 | 3,611 | 149,380 | 11,289 | 56% | 12% | 예 |

인라인 코멘트와 스레드 상태의 측정값은 다음과 같습니다.

| PR | 코멘트 중 minor | 코멘트 보이는 영역 평균 글자 수 | 코멘트 접힌 비율 | "What deep-review would do/asks" 시작 위치 | 스레드 해결됨 | Outdated | 답글 있음 |
|---|---:|---:|---:|---:|---:|---:|---:|
| #156 | 27 / 34 | 1,649 | 49% | 945 | 0 | 27 | 0 |
| #150 | 21 / 21 | 1,546 | 54% | 1,000 | 0 | 14 | 0 |
| #149 | 5 / 6 | 1,889 | 56% | 1,117 | 0 | 1 | 0 |
| #144 | 16 / 16 | 1,716 | 55% | 1,038 | 0 | 14 | 0 |
| #140 | 23 / 25 | 1,631 | 55% | 957 | 0 | 19 | 0 |
| 합계 | 92 / 102 | - | - | - | 0 | 75 | 0 |

대표 표본인 #156 본문(56,065자)의 섹션별 비중은 다음과 같으며, 나머지 4건도 분포가 유사합니다.

| 순서 | 섹션 | 글자 수 | 비율 | 시작 위치 |
|---|---|---:|---:|---:|
| 1 | 제목, 기본 사실, 길이 때문에 뺀 것 안내 | 996 | 1.8% | 0 |
| 2 | What this change does | 5,443 | 9.7% | 996 |
| 3 | How much is at stake in this change | 7,699 | 13.7% | 6,439 |
| 4 | Summary | 2,062 | 3.7% | 14,138 |
| 5 | What needs a person | 3,522 | 6.3% | 16,200 |
| 6 | What this review did not examine | 11,602 | 20.7% | 19,722 |
| 7 | How the review worked | 2,422 | 4.3% | 31,324 |
| 8 | The major findings | 5,113 | 9.1% | 33,746 |
| 9 | Finding 14, Finding 23 (줄 댓글 없는 전문) | 3,517 | 6.3% | 38,859 |
| 10 | The minor findings (표 탈락, 수만 잔존) | 388 | 0.7% | 42,376 |
| 11 | The findings left as is | 12,134 | 21.6% | 42,764 |
| 12 | How far to trust this review | 1,167 | 2.1% | 54,898 |

이에 더해 Node 26에서 `test/helpers/pull-request-review.ts`의 `renderedOf`와 `approvalOf`로 기본형, `clean` 승인(영어/한국어), 사후 `origin.judged` 양방향 정정, 답변 완료 상태를 직접 렌더링하고 지정 테스트 3개(116개 케이스 통과)를 실행해 엣지 케이스를 재현했습니다.

### 한계

- 실제 게시 표본 5건은 모두 이 저장소에서 나온 영어 리뷰이며, 리뷰 실행자와 PR 작성자가 동일합니다. 한국어 분석은 `src/review/pull-request-words.ts`와 합성 입력 렌더링에 근거하며, 실제 한국어 실행 출력은 측정하지 못했습니다.
- 브라우저에서 GitHub가 실제 렌더링한 픽셀 높이나 좁은 diff 창의 줄바꿈, 클릭 소요 시간, 사용자 오류율은 실측하지 못했습니다.
- 이 저장소는 대화 해결을 머지 조건으로 요구하지 않으므로, 102개 스레드 중 해결 0개라는 수치는 "현재 흐름이 해결로 이어지지 않는다"는 사실을 보여 줄 뿐 실제 차단 비용의 크기를 직접 증명하지는 않습니다.
- Track 2에서 검토하는 GitHub API 경로(보류 리뷰 생성 뒤 코멘트 ID 수집 후 제출, 짧은 커밋 SHA 퍼머링크 동작)는 실제 API 호출로 검증하지 않았습니다.

## 기준 모델: PR 작성자와 대응자가 리뷰를 소비하는 방식

현재 구현을 보기 전에, GitHub PR 리뷰를 읽고 대응해야 하는 사람의 실제 작업 흐름을 정의합니다.

### 독자 유형

| 역할 | 변경에 대한 사전 맥락 | 할 수 있는 행동 | 리뷰에서 가장 먼저 필요한 것 |
|---|---|---|---|
| A. 작성자 겸 리뷰 실행자 | 높음 (직접 작성) | 질문 답변, `--fix` 실행, 코드 수정, 스레드 해결 | 할 일 목록, 결정이 필요한 항목, 각 항목의 처리 명령 |
| B. 비실행 작성자 (CI 또는 리뷰어가 실행) | 높음 (직접 작성) | 코드 직접 수정, 코멘트 답글, 스레드 해결, 실행자에게 요청 | 내가 직접 고쳐야 하는지 기다려야 하는지, 구체적 수정 방향 |
| C. 대응 에이전트 | 중간 (코드 재조회 필요) | API로 본문과 코멘트 파싱, 코드 수정, 검증 | 기계적으로 명확한 유형, 심각도, 위치, 수정 방향, 현재 요구 상태 |
| D. 저맥락 리뷰어 및 메인테이너 | 낮음 (diff 미열독) | 방향 결정, 위험 판단, 승인 또는 머지 결정 | 변경의 핵심(무엇과 왜), 위험과 미확인 사실, 질문과 규칙 이탈 |

비전 노트(`docs/2026-11-05-vision.md`)는 주로 역할 D를 기준 독자로 삼는 반면, PR 리뷰를 처리하고 머지까지 끌고 가는 일상의 대응자는 대부분 역할 A, B, C입니다. 좋은 PR 리뷰 구조는 역할 D가 요구하는 맥락과 신뢰 근거를 버리지 않으면서도 역할 A, B, C의 대응 경로를 막지 않아야 합니다.

### 대응자가 리뷰를 만나는 네 화면과 소비 순서

GitHub에서 리뷰는 알림(본문 앞부분이 요약 역할), Conversation 탭(본문 + 스레드 나열, `<details>` 접힘), Files changed 탭(본문 없이 파일/줄 순서로 스레드만 노출), API 원문(접힘 효과 없음)의 네 화면으로 소비됩니다. 여기서 두 가지 전제가 나옵니다. **본문은 판정과 작업 색인을 맡고, 인라인 코멘트는 본문 없이도 혼자 읽고 처리할 수 있어야 합니다.**

```mermaid
flowchart LR
    S1["S1. 5초 판정: 승인 여부, 할 일 수, 위험"] --> S2["S2. 내 차례인 결정: 미답변 질문, 규칙 예외"]
    S2 --> S3["S3. 작업 색인: 심각도별 위치와 스레드 이동"]
    S3 --> S4["S4. 스레드별 처리: 문제, 수정안, 근거 확인"]
    S4 --> S5["S5. 종료 및 Resolve: 반영 확인, 닫기 조건"]
    S5 -.->|"의심되거나 오해 시에만"| S6["S6. 맥락 및 감사: 상세 변경 설명, 절차, 통계"]
```

그림 1. PR 작성자와 대응자의 리뷰 소비 순서.

| 기준 | 내용 |
|---|---|
| C1. 첫 화면 판정 | 본문 첫 화면(약 1,500자 이내)에서 승인 상태, 사람을 기다리는 항목 수, 수정 대상 수, 위험 등급을 바로 알 수 있어야 합니다. |
| C2. 행동 요구 순서 | 나만 답할 수 있는 결정, 고쳐야 할 결함, 참고할 맥락과 감사 자료의 순서로 놓여야 합니다. |
| C3. 시점 일관성 | 본문의 승인, 요약, 목록, 인라인 코멘트가 모두 같은 기준 시점의 현재 요구를 일관되게 말해야 합니다. |
| C4. 단일 진실 위치 | 한 사실의 전문은 한 곳에 두고, 다른 자리에서는 짧은 요약과 링크로 가리켜야 합니다. |
| C5. 인라인 2줄 스캔 | Files changed 탭에서 코멘트 첫 두 줄만으로 번호, 심각도, 유형, 요지, 독자에게 요구하는 행동을 알 수 있어야 합니다. |
| C6. 정적 문서 접힘 | 모든 리뷰에서 동일한 절차 설명, 용어 사전, 일반 면책 문구는 기본적으로 접혀 있어야 합니다. |
| C7. 1클릭 목적지 일치 | 지적 사항 이름은 대화가 일어나는 스레드(또는 본문 앵커)로, 코드 위치는 코드로 연결되고 목적지가 문구에 드러나야 합니다. |
| C8. 종료 경로 | 각 스레드는 무엇이 충족되면 닫아도 되는지 알 수 있어야 하고, 해결로 이어지는 경로가 있어야 합니다. |
| C9. 길이 절단 우선순위 | 길이 한도에 걸릴 때 감사용 자료와 정적 해설이 작업 색인보다 먼저 빠져야 합니다. |

## 현재 `deep-review publish` 출력의 문제점

아래에서 각 항목은 현재 설계가 의도한 바를 먼저 밝힌 뒤, 작성자 및 대응자 관점에서 드러난 결함이나 노이즈를 코드 위치와 측정값으로 정리합니다.

### A. 정확성과 상태 일관성 결함 (즉시 수정 대상)

#### A1. 사후 `origin.judged` 정정 시 승인 조건과 본문 안내의 정면 모순 (C3)

설계 의도: [`2026-12-06-what-a-review-asks.requirements.md`](../changes/2026-12-06-what-a-review-asks.requirements.md)는 최초 설명과 배치, 집계를 유지하고 사후에 기록된 사람의 `origin` 판단을 항목 아래 고정 안내문으로 덧붙입니다. 한편 승인 판단(`src/review/approval.ts:98-113`)은 현재 요구(`current`)를 읽습니다.

문제: `src/review/pull-request-view.ts:277-305,413-432`와 `src/review/pull-request-form.ts:1308-1315,1520-1523`은 최초 결정(`decided`)만으로 요약 표, 다음 행동 안내, 주요 지적 유무를 렌더링합니다. 그 결과 `test/review/pull-request-responses.test.ts:186-190` 사례에 `clean` 정책을 적용해 기존 결함 1건을 사람이 `introduced`로 정정하면, 같은 본문에 아래 문장이 연달아 출력됩니다.

```text
Approval: not given. Policy: `clean`. Not met: findings to fix or to ask: 1 (the policy requires none).
...
deep-review asks for no change, so nothing on this branch needs to change.
...
No major finding asks for a fix or a question.
### For a later change
<details><summary>The findings for a later change</summary>
... After the writer wrote this review, a person recorded an origin, and this review now asks the change to correct this finding...
```

반대 방향(`test/review/pull-request-responses.test.ts:216-228`, `introduced`를 `existing`으로 정정)에서는 `Approval: given`으로 승인되면서도 본문에 `To fix: 1`과 `--fix` 명령이 남고, 인라인 코멘트에는 `Status: left as is`와 "더 이상 고치지 않음" 안내 바로 아래 `**What deep-review would do.**`가 함께 출력됩니다. 최초 집계 보존이라는 설계 의도를 유지하더라도, 현재형 행동 지시("이 브랜치에서 바꿀 것은 없습니다")와 현재 할 일 색인은 `current` 요구를 따라야 합니다.

#### A2. 답변을 마친 항목이 미결 항목처럼 다시 표시됨 (C3)

설계 의도: `src/review/pull-request-view.ts:419-423`은 `openQuestion`과 `openDeparture`로 열린 항목을 구분하며, 답변 완료 뒤에는 상단 일반 답변 명령을 숨깁니다(`test/review/pull-request-form.test.ts:154-160`).

문제: 세 곳에서 이 열린 상태 판정이 일관되게 쓰이지 않습니다.

- `departureBlocks`(`src/review/pull-request-form.ts:607-615`)는 `openDeparture`를 확인하지 않고, 이미 `rejected` 또는 `accepted` 상태인 규칙 예외 코멘트에도 `Command to accept`와 `Command to reject` 두 명령을 모두 출력합니다.
- `minorSection`(`src/review/pull-request-form.ts:1571-1574`)은 `finding.question !== null || finding.departure !== null`만 검사해, 답변을 마친 minor 질문도 `Need a person: [Finding 2]`로 계속 표시합니다.
- `needsSection`(`src/review/pull-request-form.ts:1389-1398`)은 질문과 규칙 예외 중 하나만 열려 있어도, 이미 모두 답변된 유형의 플래그(`--option <k>`, `--accept`, `--reject`)까지 함께 안내합니다.

#### A3. `Status` 라벨이 세 가지 서로 다른 뜻으로 충돌함 (C5)

`statusLabel`이 지적 사항의 사후 상태(`findingFacts`, `src/review/pull-request-form.ts:428`), 질문의 답변 여부(`questionFacts`, `:558-559`), 규칙 이탈의 수락 여부(`departureFacts`, `:567-568`)에 모두 같은 이름으로 쓰입니다. 실제 PR #156의 Finding 31 코멘트에는 `Decision: ask the author. Status: to fix.`와 `Recommended option: 2. Status: answered.`가 한 코멘트에 공존해, 첫 줄이 "질문하기로 했는데 왜 고칠 예정인가"로 오독됩니다.

#### A4. `Critical`과 `Major` 집계의 불일치 및 영역 색인의 심각도 누락 (C1, C5)

`summaryFacts`(`src/review/pull-request-form.ts:1311`)는 `Critical`과 `Major`(`counts.major - counts.critical`)를 분리해 세는 반면, `trustTables`(`:1768-1770`)의 `Of them major`는 `critical`을 포함합니다(`reviewCountsOf`, `src/review/pull-request-view.ts:254`). 동시에 `areasSection`(`src/review/pull-request-form.ts:1509-1529`)은 `critical`과 `major`를 함께 묶어 보여 주면서도 `findingLine`에 심각도를 표시하지 않아, 작성자가 색인에서 `critical` 1건을 가려낼 수 없습니다.

#### A5. PR 리뷰에 출력되지 않는 `severityValues` 유령 용어집 (C6)

설계 의도: `docs/changes/2026-11-05-severity-rubric.md`는 심각도를 `effect`, `reach`, `recovery` 세 값으로 정의했고, 로컬 보고서에는 각 finding의 `reason`이 함께 출력됩니다.

문제: PR 리뷰에서는 `entry.finding.reason`을 출력하지 않습니다(`test/review/pull-request-form.test.ts:677`도 미출력을 검증). 그럼에도 `howSection`(`src/review/pull-request-form.ts:1479`)은 `words.severityValues`(`src/review/pull-request-words.ts:596,1007`)를 매 리뷰마다 약 600자 펼쳐 출력해, 본문과 코멘트 어디에도 등장하지 않는 `loss/wrong/costly/none`, `always/common/rare`, `self-fixed/needs-fix/unnoticed` 용어를 설명합니다.

#### A6. 한국어 시제 충돌과 코드 제목 오표기

- `src/review/pull-request-words.ts:1021-1025`에서 `decisionValues.fix`("고칠 결정")와 `statusValues.fixed`("이미 고침")가 모두 `'고침'`으로 번역되어, `결정: 고침.`이 이미 수정이 끝난 것처럼 읽힙니다.
- `codeLines`(`src/review/pull-request-form.ts:731-743`)는 `Code at the reviewed head:`(`리뷰한 head의 코드:`) 제목 아래에 삭제된 줄의 `At the merge base:` 링크까지 함께 묶어 출력합니다.

### B. 리뷰 본문의 정보 위계와 노이즈

#### B1. 첫 화면에 판정이 없고, 이미 계산된 대기 항목 수가 일반 본문에 없음 (C1)

`headingFacts`(`src/review/pull-request-form.ts:1077-1081`)는 커밋 해시, 파일 수, `After the review: no file changed`만 출력합니다. `Summary` 표는 실제 5건에서 9,416자에서 14,138자 뒤에 나타나며, 승인 정책이 없는 경우 GitHub 타임라인에도 `commented`로만 보여 critical 1건이 있는 리뷰와 0건인 리뷰가 구별되지 않습니다. 흥미롭게도 길이 초과 시 쓰는 최소 형식 `floorBody`(`:1167-1173`)는 이미 미답변 질문, 미검토 규칙 이탈, 미결정 선택의 수를 한 줄(`waitingLabels`)로 계산해 출력하지만, 정작 일반 본문 상단에는 이 요약이 없습니다.

#### B2. 대응자의 할 일이 변경 핵심, 위험, 요약, 검토 누락 뒤에 묻힘 (C2)

설계 의도: 비전 노트 원칙 5는 핵심, 질문, 이탈, 검토하지 않은 것 순서를 요구하고, `2026-12-03-risk-of-a-change` R10은 위험을 핵심 바로 뒤에 두었습니다.

문제: 실제 표본 5건에서 `What this change does`는 5,443자에서 5,981자, `How much is at stake`는 2,617자에서 7,893자입니다. 원칙 6이 핵심을 "몇 문장으로" 말하라고 했음에도 `roles/fragments/writer-explanation.md:70-80`은 `what` 약 4,000자, `why` 약 2,000자를 안내해 분량이 커졌습니다. 그 결과 작성자가 가장 먼저 봐야 할 `What needs a person`이 11,289자에서 16,200자 뒤로 밀리고, `The major findings`는 27,311자에서 33,746자 뒤에야 시작합니다.

#### B3. 매 리뷰마다 동일한 정적 해설과 면책 문구가 펼쳐진 채 반복됨 (C6)

- `howSection`(`src/review/pull-request-form.ts:1475-1499`)은 역할 설명, 6열 내부 파이프라인 퍼널 표, 7노드 세로 Mermaid 다이어그램, 판정 및 심각도 사전을 매 리뷰마다 접지 않고 `Major findings` 바로 위에 둡니다(실제 5건 중 4건에서 2,317자로 동일).
- `riskMeanings`(`src/review/pull-request-form.ts:1285`, 약 400자)가 매번 위험 등급과 설명 사이에 펼쳐져 흐름을 끊습니다.
- "모델이 썼고 검증자가 확인하지 않았다 / 사람이 diff를 읽지 않았다"는 취지의 면책 문구가 `coreWhoseWriter`, `approvalNotices`, `riskModelNotice`, `approvalTrust`, `modelNotice` 등 최대 5곳에 분산 반복됩니다.

#### B4. 같은 사실의 2~4중 중복과 제목 없는 `inFullSection`의 계층 혼선 (C4)

- 후보 수, 반박 수, 지적 수, 검사 미실행, 갭 목록이 `Approval block`, `Summary`, `Not examined`, `How the review worked`, `How far to trust`에 걸쳐 2~4회 반복됩니다.
- 하나의 주요 질문 또는 규칙 이탈은 `Summary` 산문, `What needs a person`, `The major findings`, 인라인 코멘트(또는 본문 전문)까지 최대 4번 등장합니다.
- `inFullSection`(`src/review/pull-request-form.ts:1536-1559`)은 자체 상위 헤딩 없이 `### Finding N`을 바로 출력하므로, `### The major findings` 바로 아래에 diff 밖의 **minor** 지적 사항까지 동급 `###` 헤딩으로 섞여 보입니다.

#### B5. 60,000자 제한에서 감사용 자료보다 minor 색인이 먼저 빠짐 (C9)

설계 의도: `2026-11-14-review-that-always-posts` R2 표 1행은 minor 표가 코멘트를 반복하므로 가장 먼저 뺀다고 정했습니다(`src/review/pull-request-fit.ts:80`).

문제: 표가 반복하는 것은 설명 내용이지만, 표가 제공하는 것은 **색인**입니다. 실제 5건 중 2건(#140, #156)에서 minor 표가 탈락해 작성자가 27개 minor 스레드의 전체 목록을 잃은 반면, 같은 본문에는 접힌 `Findings left as is`(12,134~19,765자, 본문의 22~33%)와 반박된 후보 23건, 정적 `How the review worked`(2,317자 이상, `fitOrder` 일반 단계에 아예 없음)가 그대로 남았습니다. 또한 40자 커밋 SHA 퍼머링크 URL이 본문 전체의 12~19%를 차지해 절단을 앞당깁니다.

#### B6. "사람이 해야 할 일"에 비차단 항목이 섞이고, 0건 섹션도 공간을 차지함 (C2)

- `needsSection`(`src/review/pull-request-form.ts:1387-1391`)은 `2026-11-09` PD8에 따라 질문과 규칙 이탈 뒤에 "아무것도 기다리지 않는" 살펴볼 이유(공개 인터페이스, 넓은 영향, PLAUSIBLE 수정)를 함께 둡니다. 실제 #156에서는 3,522자 중 실제 질문 1건은 약 450자이고 나머지가 살펴볼 이유였습니다.
- 질문과 규칙 이탈 0건, major 0건, 갭 0건일 때도 섹션 헤딩과 안내가 남으며, `writer-explanation.md:227`은 갭이 없을 때도 writer가 산문을 쓰도록 지시합니다.

### C. 인라인 코멘트의 스캔성과 대응성

#### C1. 첫 줄이 아무것도 말하지 않고, 메타데이터 줄의 시각적 위계가 평탄함 (C5)

`findingHeading`(`src/review/pull-request-form.ts:539`)과 `findingFacts`(`:425-439`)는 `**Finding 1**`, 빈 줄, `**제목**`, 빈 줄, `Severity: major. Verdict: CONFIRMED. Checked by: tracing the code. Decision: fix.` 순서로 출력합니다. Files changed 탭은 파일 순서로 코멘트를 보여 주므로, 작성자가 critical 1건과 minor 27건이 섞인 화면에서 매 스레드마다 세 단락을 읽어야 무게와 유형을 파악할 수 있습니다.

#### C2. 행동 문장이 약 1,000자 뒤에 나오고, minor 코멘트가 지나치게 김 (C5)

`2026-11-04-review-that-reads-as-a-report` R5는 minor 코멘트를 "문제와 deep-review가 할 일을 한 단락으로" 정했으나, `roles/fragments/writer-explanation.md:161-203`이 심각도 구분 없이 `title` ~400자, `problem` ~2,000자, `fix.text` ~2,000자를 안내합니다. 그 결과 실제 minor 코멘트도 평균 2,809~3,794자(보이는 부분 ~1,500자)에 달하며, `What deep-review would do/asks`는 코멘트 시작 후 평균 945~1,117자 뒤에야 나타납니다.

#### C3. 스레드가 독자에게 요구하는 행동과 닫기 조건을 말하지 않음 (C5, C8)

수정 코멘트는 `What deep-review would do`라고만 적을 뿐, "사람이 지금 답해야 하는지 / 수정 단계가 적용할 것인지 / 언제 스레드를 닫아도 되는지"를 말하지 않습니다. 실제 스레드의 90.2%(92/102)인 minor 수정은 아무 답도 요구하지 않지만, 질문 스레드와 겉모습이 같습니다.

#### C4. 코멘트 내부 중복과 좁은 폭의 5열 질문 표 (C4, C5)

- 질문 코멘트(`decisionBlocks`, `src/review/pull-request-form.ts:717`; `questionBlocks`, `:639-655`)에서 `**What deep-review asks.**`(`action`) 바로 아래에 `**The question.**`(`ask.question`)이 연달아 나와 같은 질문을 두 번 말합니다.
- 실제 #156의 Finding 31처럼 권하는 선택지가 `What deep-review asks`, 선택지 표, 사실 줄(`Recommended option: 2`), `Why deep-review recommends it`까지 보이는 영역에서만 4번 반복됩니다.
- 선택지 5열 표(`Option | What it means | What it costs | The rule from then on | Edits the code`)는 셀당 400자 가이드와 맞물려 좁은 GitHub 인라인 diff 창에서 가로 폭이 깨지기 쉽고, 표 바로 아래 `Option that stands until an answer: 1. Edits the code: no.` 줄은 `Edits the code`가 어느 대상의 속성인지 모호하며 표 마지막 열과 중복됩니다.
- 수정 코멘트에서는 수정 내용이 `What deep-review would do`(보임), `**The fix.**`(접힘), `Approach:`(접힘)의 세 가지 표현으로 중복됩니다.

#### C5. 자명한 코드 링크와 긴 안내문 반복

- 이미 `src/a.ts:4`에 달린 minor 인라인 코멘트 끝에도 `Code at the reviewed head: [src/a.ts:4](...)`가 다시 붙습니다(`src/review/pull-request-form.ts:738-744`).
- 답하는 방법 안내문(`answerNotices`, 약 200자)과 규칙 이탈 안내문(`departureNotices`)이 본문과 모든 해당 코멘트마다 반복됩니다(`:614,654,1398`).

### D. GitHub 인터랙션과 스레드 수명 주기

#### D1. 본문 링크 클릭 시 PR 이탈 및 위치 미표기 (C7)

`hrefOf`(`src/review/pull-request-form.ts:363-367`)는 인라인 코멘트가 있는 finding의 번호 링크를 `/blob/<head>/path#L<line>`으로 만듭니다. 리뷰와 코멘트를 한 번의 API 호출로 게시해 게시 전 코멘트 URL이 없다는 이유와, R14(푸시로 움직이지 않는 링크) 때문입니다. 그러나 독자는 `Finding 1`을 눌러 스레드로 이동하기를 기대하며, 정작 본문 목록에는 파일 경로와 줄 번호도 표시되지 않아 Files changed 탭에서 수동으로 찾아가야 합니다. 코멘트에서 본문으로 돌아가는 링크도 없습니다.

#### D2. 스레드 해결 경로 부재 (C8)

실제 표본 102개 스레드 중 해결 0개, 답글 0개, Outdated 75개였습니다. 게시 후 본문과 코멘트를 수정하지 않으며(`src/review/publish.ts:535-536`), 수정 단계가 끝나도 스레드에 답글이나 해결 처리가 일어나지 않고, PR 답글도 읽지 않습니다(`2026-11-01` 제안에서 후속 과제로 남김). 대화 해결을 요구하는 저장소에서는 작성자가 34개 스레드를 일일이 열어 수정 반영 여부를 대조하고 닫아야 합니다.

#### D3. `minor` 90% 스레드 집중과 `minor-ok` 승인의 충돌

`placeFindings`(`src/review/pull-request-view.ts:70-80`)는 `review.approval` 정책과 무관하게 `minor`까지 모두 개별 인라인 스레드로 생성합니다. 따라서 `review.approval = "minor-ok"`로 `APPROVE`를 주더라도, 대화 해결을 요구하는 저장소에서는 minor 인라인 스레드들이 그대로 머지를 차단하는 모순이 발생합니다.

#### D4. 승인 블록의 혼합 줄과 설정 파일명 생략

승인 블록(`approvalBlock`, `src/review/pull-request-form.ts:904-924`)은 약 25줄로 길며, 특히 `looksLine`(`:989-1004`)이 살펴볼 이유(굵은 문장), 실행한 검사, 검토 누락을 한 줄에 이어 붙여 경계가 흐립니다. 또한 `the repository's file`이 실제로 `.deep-review/config.toml`임을 밝히지 않습니다.

### E. 문구와 한국어 가독성

- **3인칭 실행자 표현의 반복과 비실행 작성자 안내 부재:** `the person who ran the review`와 `on the machine that holds the run`이 10곳 이상 반복됩니다(`src/review/pull-request-words.ts:426,479-480,508-509,641-642,736,756,758`). CI나 리뷰어가 실행한 경우 PR 작성자(역할 B)가 무엇을 해야 하는지 안내가 없습니다.
- **길이 초과 안내문 12종의 장황함:** 본문 최상단의 `leftOutNotice`(`:736`)가 약 700자이며, "작성 모델의 답이 어느 컴퓨터에 남는지"까지 매번 길게 설명합니다.
- **한국어 표의 용어 불일치와 직역투(`src/review/pull-request-words.ts:830-1237`):**
  - 역할명이 `분류 작업자(triage)`, `평가 작업자(assessor)`, `찾는 작업자`, `검증자`, `설명 모델`로 섞여 있습니다.
  - 직역투 표현: `사용자가 보는 것에 닿음` / `닿는 곳` (`Reach` 직역), `빠진 곳`, `승인: 함 / 하지 않음`, `함께 붙일 것 중 하나`, `상태: 유지됨`, `이 변경에 걸린 위험`, `Head` / `Merge base` 대소문자 불일치.
  - 한국어에서 4~6개 라벨이 마침표로 이어지는 `factsLine`(`권하는 선택지: 2. 답하기 전까지 유지되는 선택지: 1. 코드를 고침: 아니오. 상태: 답하지 않음.`)은 어순과 스캔성이 떨어집니다.
  - 접힌 결정 원문이 영어로 나올 수 있다는 안내가 `recordNotice`(`:1081`)에 없어 한국어 독자가 갑자기 영문을 만나게 됩니다.

## 핵심 설계 쟁점과 교차 검토 판단

세 독립 분석에서 해법이 갈린 다섯 가지 트레이드오프와 권장 결론입니다.

### 쟁점 1: 본문 최상단 순서 (할 일 우선 vs 변경 핵심 우선)

작성자만 보면 "Status -> Action -> Core"가 가장 빠르지만, 비전 노트 원칙 5는 저맥락 리뷰어를 위해 "Core -> Questions -> Departures -> Not examined"를 요구합니다. 교차 검토 결론은 **최상단 2줄 상태 표(Waiting on a person, To fix, To ask, Left as is, Risk) -> 축약된 Core(제목, `what` 첫 단락, `why`, 출처만 펼치고 나머지 단락과 다이어그램은 `<details>`로 접음) -> What needs a person(질문과 규칙 이탈만)** 순서입니다. 이 배치는 원칙 5의 취지를 지키면서 실제 #156 기준 첫 할 일 위치를 16,200자에서 약 2,500자로 앞당깁니다.

### 쟁점 2: `fix` 코멘트에서 `written.fix.text` 노출 여부

작성자가 직접 수정할 때 구체적 수정안이 바깥에 보이면 편하지만, 실측 결과 인라인 코멘트의 보이는 영역만 이미 평균 1,546~1,889자입니다. `fix.text`까지 펼치면 코멘트 노이즈가 오히려 악화됩니다. 따라서 바깥에는 **짧아진 `problem` + 구체적 방향을 담은 `action` 1~2문장 + 핵심 근거 1줄**을 두고, `fix.text`와 거부 대안 및 결정 원문은 접되 요약 라벨에 `"상세 수정안 및 결정 원문"`을 명시해 1클릭으로 열 수 있게 하는 편이 낫습니다.

### 쟁점 3: 질문(`ask`) 선택지 형식 (5열 표 유지 vs 번호 카드 전환)

넓은 화면에서는 5열 표가 뜻, 비용, 규칙 비교에 강점이 있지만, 좁은 GitHub 인라인 diff 창에서는 셀당 400자 텍스트가 세로 벽으로 깨질 위험이 큽니다. 우선 **중복인 `What deep-review asks` 제거**와 **추천 및 기본 표시의 옵션 통합**을 즉시 적용하고, 인라인 코멘트에서는 `Edits the code` 열을 첫 열 표시로 합친 4열 표와 번호 매긴 리스트 카드 중 어느 쪽이 좁은 화면에서 더 읽기 쉬운지 실제 GitHub 브라우저 화면에서 비교 검증하는 것이 안전합니다.

### 쟁점 4: `minor` 인라인 스레드 정책

실측 결과 스레드의 90.2%(92/102)가 minor이지만, 모든 minor를 기본값으로 본문에만 넣으면 직접 고치는 작성자(역할 B)와 에이전트(역할 C)의 줄 단위 발견성이 떨어집니다. 따라서 3단 조합을 권장합니다. 첫째, 즉시 모든 코멘트 둘째 줄에 `Needs from a person: nothing`을 명시하고 minor 분량을 줄입니다. 둘째, 대화 해결 필수 저장소와 `review.approval = "minor-ok"` 환경에서 minor 스레드 폭증을 막기 위해 옵트인 설정(예: `minor` 인라인 스레드 억제 또는 `code`-only minor 본문 통합)을 제공합니다. 셋째, 중기적으로 `--fix` 완료 시 스레드에 수정 커밋 답글을 달고 자동 해결하는 수명 주기를 도입합니다.

### 쟁점 5: 본문에서 인라인 스레드 직접 링크 (`#discussion_r<id>`)

한 번 게시한 리뷰를 수정하지 않는 현재 원칙과 복구 복잡도를 고려해 2단계로 나눕니다. 1단계(API 변경 없음)로 본문 색인에 `` `src/a.ts:4` (inline comment) ``와 `(body detail)`을 명시해 blob 링크의 목적지를 투명하게 밝히고, 2단계로 GitHub pending review API(또는 게시 후 1회 본문 갱신 및 원장 기록)의 동작을 검증해 스레드 직접 링크로 전환합니다. 스레드 직접 링크는 URL 길이를 약 130자에서 약 70자로 줄여 60,000자 절단 압박도 함께 완화합니다.

## 개선 제안 및 목표 레이아웃

### Track 0: 정확성 및 일관성 결함 수정 (논쟁 여지 없음, 최우선)

1. **사후 `origin.judged` 시점 일치:** `demandOf(review, id, 'current')` 기준으로 본문 상단 상태, 다음 행동 안내(`nextNotices`), 현재 할 일 색인을 정렬합니다. 최초 리뷰 당시 집계와 달라진 항목은 "최초 리뷰 당시"와 "현재 요구"를 구분 표기하고, 수정 요구가 남아 있는 상태에서 "바꿀 것이 없음"이 절대 나오지 않게 합니다.
2. **답변 완료 항목 미결 재노출 제거:** `departureBlocks`, `minorSection`의 `Need a person`, `needsSection`의 플래그 목록 모두 `openQuestion`과 `openDeparture` 기준으로 통일합니다.
3. **모호 및 오표기 라벨 수정:** `Status` 라벨을 `After the answer` / `Answer` / `Departure` 세 개로 분리합니다. 한국어 `decisionValues.fix`를 `'수정 제안'`(또는 `'고칠 예정'`)으로 바꿔 `statusValues.fixed`('고침')와 구분합니다. `Code at the reviewed head`를 `Evidence` / `근거 코드`로 바꾸고 링크마다 head/base를 표시합니다.
4. **유령 용어집 제거 및 심각도 표기 일치:** PR 리뷰에 출력되지 않는 `severityValues` 설명을 PR 리뷰에서 제외합니다. `areasSection`의 각 행에 `critical` / `major` 심각도를 표시하고, Summary 표와 Trust 표의 `major` 집계 기준을 일치시킵니다.

### Track 1: 본문 및 인라인 레이아웃과 노이즈 개편 (원장 및 API 변경 없음)

5. **본문 최상단 상태 표와 섹션 재배치:** `floorBody`의 대기 항목 수와 `summaryFacts`의 결정을 본문 최상단 표 하나로 올리고, 커밋 메타와 관련 저장소는 하단 `lastSection`으로 통합합니다. `Core`는 제목, `what` 첫 단락, `why`, 출처만 펼치고 나머지와 다이어그램은 접습니다. 바로 뒤에 **질문과 규칙 이탈만 담은 `What needs a person`**을 배치하고, 살펴볼 이유와 `Not confirmed` 위험 사실은 별도 섹션(`Where a person should look`)으로 분리합니다.
6. **정적 해설 및 신뢰도 통합 접힘과 `fitOrder` 개편:** `How the review worked`(7노드 Mermaid, 역할 설명, 용어집), `How far to trust` 상세 표, `riskMeanings`, 긴 `leftOutNotice` 해설, 중복 면책 문구를 본문 끝 `<details><summary>About this review</summary>` 하나로 모읍니다. `fitOrder`에서는 고정 설명 축약과 감사용 자료(`refuted`, `risk-reasons`, `left` 기록)가 경량화된 minor 색인보다 먼저 빠지도록 순서를 바꿉니다.
7. **색인 통합, `inFullSection` 헤딩 추가, 0건 섹션 압축:** `Major` 색인 행에서 긴 행동 문장과 기본 `Verdict: CONFIRMED`를 빼고 `(critical, fix)`와 `path:line` 중심으로 짧게 만듭니다. `Minor` 색인은 5열 표 대신 경량 한 줄 목록으로 바꿉니다. diff 밖 finding 목록에 `### Findings outside the diff` 헤딩을 추가하고, `Findings left as is`의 중첩 `<details>`를 제거합니다. 질문, 이탈, 갭이 0건일 때는 별도 장문 섹션 대신 한 줄로 압축합니다.
8. **인라인 코멘트 리디자인:**
   - 첫 줄: `**Finding 20 (minor, fix): <제목>**` (`PLAUSIBLE`, `unverified`만 첫 줄 괄호에 추가).
   - 둘째 줄: 닫힌 목록의 요구 행동 (`Needs from a person: nothing / an answer / accept or reject.`).
   - 질문 코멘트에서 `What deep-review asks` 제거, 추천 및 기본 표시를 옵션 1열 또는 헤더로 통합, `Why it is not CONFIRMED`는 접힘으로 이동.
   - 긴 실행자 안내문은 본문 `What needs a person`에 1회만 두고(비실행 작성자 안내 포함), 코멘트에는 복사 가능한 1줄 명령만 남김.
   - minor 인라인 코멘트에서 자명한 동일 단일 줄 링크 생략.
9. **한국어 표 및 승인 블록 정리:** 역할명을 `작업자`로 통일하고, 직역투 라벨(`닿음`, `빠진 곳`, `함께 붙일 것 중 하나`, `승인: 함`)을 자연스럽게 정비합니다. 4개 이상 나열되는 `factsLine`은 표나 목록으로 바꿉니다. 승인 블록의 `looksLine`을 3줄 목록으로 분리하고 `.deep-review/config.toml` 경로를 명시하며, 한국어 `recordNotice`에 원문이 영어일 수 있음을 밝힙니다.

### Track 2: 프롬프트, 스레드 정책, GitHub 워크플로우 확장 (별도 제안 및 실측 검증)

10. **`writer-explanation.md` 분량 가이드 현실화:** minor의 `problem`(~500자)과 `fix.text`(~600자)를 major와 분리하고, `title` 1줄화, `core.what` 첫 단락 TL;DR 원칙을 강화합니다. 갭이 0건일 때 `notExamined` 산문을 생략하거나 한 줄로 제한합니다.
11. **`minor` 인라인 스레드 억제 옵션:** `review.approval = "minor-ok"` 또는 대화 해결 필수 저장소에서 minor(또는 `code`-only minor)를 인라인 스레드 대신 본문 색인에만 두는 옵트인 설정을 검토합니다.
12. **스레드 직접 링크와 스레드 수명 주기:** pending review API 또는 게시 후 본문 1회 갱신으로 `Finding N`을 `#discussion_r<id>`에 연결합니다. `--fix` 완료 시 수정 커밋 답글 및 자동 Resolve, 새 head 리뷰 시 이전 스레드 정리, PR 답글 수집으로 확장합니다.

### 목표 레이아웃 예시

#### 리뷰 본문 목표 구조 (승인 정책 없음, 영어 기준)

```markdown
## deep-review's review of this pull request

| Waiting on a person | To fix | To ask the author | Left as is | Risk of the change |
|---|---|---|---|---|
| 1 (questions 1, rule departures 0) | 7 (critical 1, major 2, minor 4) | 1 (answered 0) | 3 | medium, worst case high |

### What this change does

**<변경 제목>**

<what 첫 단락: 2~3문장으로 무엇이 바뀌는지 설명>

**Why.** <변경 이유>  Sources: [`abc1234`](...), [`docs/proposal.md`](...)

<details><summary>How the change does it (details & diagram)</summary>
<what 나머지 단락, Mermaid 다이어그램>
</details>

<sub>Model reading of the code and commits; not examined by a verifier.</sub>

### What needs a person

- **Question - Finding 2 (`src/a.ts:12`, inline):** Should `parse()` throw or return empty on empty input? Recommended: option 2 (edits code). Stands until answered: option 1 (no edit).

How to answer: run the command below in the clone that ran this review. Replies on this pull request are not read yet. If you did not run the review, share your choice with the person who did.

Command: `deep-review answer --run 81a3a838 --finding <n> --option <k>`

### Summary and findings

<작성 모델의 요약>

Next: `deep-review review --pr 42 --fix` applies fixes and recorded answers in the clone that ran this review; nothing on this branch changes until pushed.

**<영역 1 제목>** <영역 소개>
- **Finding 1 (critical, fix):** <제목> - [`src/a.ts:4`](...) (inline)
- **Finding 3 (major, fix, PLAUSIBLE):** <제목> - [`src/b.ts:20`](...) (inline)

<details><summary>Minor findings: 4 (to fix 3, to ask 1)</summary>

- Finding 2 (minor, question, open): <제목> - [`src/a.ts:12`](...) (inline)
- Finding 4 (minor, fix): <제목> - [`src/c.ts:8`](...) (inline)

</details>

### Findings outside the diff

<a id="finding-5"></a>

#### Finding 5 (major, fix): <제목>
...

### Where a person should look

- **Not confirmed (risk):** <확인하지 못한 사실 1>
- **Public interface:** <변경 설명> - Files: [`src/a.ts`](...)
- **Fixes on a PLAUSIBLE verdict:** Finding 3

<details><summary>Risk assessment details and assessor reasons</summary> ... </details>

### What this review did not examine

- Checks run in this review: none.
- Review pass not run: `FOOTGUNS`.
- Excluded by `scope.exclude`: 3 paths (`*.lock`, repository config).

<details><summary>Refuted candidates: 1</summary> ... </details>
<details><summary>Deferred for follow-up (1) and left as is (3)</summary> ... </details>
<details><summary>About this review: how it worked, glossary, and trust metrics</summary>
<역할 설명, 후보-지적 수 표, 흐름도, 판정/심각도 뜻, 판정/확인방법 표, 모델 고지>
</details>

<sub>Reviewed by deep-review 0.0.0+dev | Runtime: claude 2.1.283 (opus, sonnet) | Run: `81a3a838` | Commits: `11111111..22222222` (3 files)</sub>
```

#### 인라인 코멘트 목표 구조 (Fix / Question)

```markdown
<!-- Fix 코멘트 (minor 예시) -->
**Finding 20 (minor, fix): Mutable variable travels 300 lines from assignment to read**

Needs from a person: nothing. The fix pass applies this fix.

**What goes wrong.** `reviewedIdentity` is declared near the top of the function, assigned in the launch step, and read 300 lines later, forcing readers to search for other writers.

**What deep-review would do.** Compute it as a constant in the launch step and pass it directly to the namer function.

<details><summary>Verdict CONFIRMED (traced) | Full fix notes, verifier check, and recorded decision</summary>
...
</details>

<sub>Finding: `DESIGN-4`. Run: `81a3a838`.</sub>
```

```markdown
<!-- Question 코멘트 -->
**Finding 2 (minor, question, PLAUSIBLE): Undefined behavior on an empty input**

Needs from a person: an answer. Option that stands until an answer: 1 (no edit).

**What goes wrong.** Callers cannot tell whether `parse()` treats an empty file as an error or an empty result.

**The question.** Should `parse()` reject an empty file or return an empty result? The repository states no rule.

| Option | What it means | What it costs | The rule from then on |
|---|---|---|---|
| **1** (stands, no edit) | `parse()` throws. | Callers must catch it. | Empty input is an error. |
| **2** (recommended, edits) | `parse()` returns an empty result. | Empty files pass silently. | Empty input is valid. |

**Why deep-review recommends option 2.** Empty files are common and throwing breaks existing callers.

Command: `deep-review answer --run 81a3a838 --finding 2 --option <k>` (see "What needs a person" in the review for how to answer).

<details><summary>Why PLAUSIBLE, verifier check, and recorded options (applied by answer)</summary>
...
</details>

<sub>Finding: `SWEEP-1`. Run: `81a3a838`.</sub>
```

## 비전 노트 및 기존 제안서와의 긴장과 조율

| 원칙 또는 제안 | 작성자 관점과의 긴장 | 조율 방안 |
|---|---|---|
| 비전 원칙 5 (핵심, 질문, 이탈, 누락 순서) | 작성자는 판정과 할 일부터 보고 싶고, 원칙 5는 핵심을 증거 뒤에 두는 것을 금지함 | 최상단에는 실행 사실인 2줄 상태 표만 두고, 바로 아래에 핵심의 무엇과 왜(첫 단락 + `Why`)를 펼친 채 유지하며 방법(how)과 다이어그램만 접음 |
| 비전 원칙 6 (저맥락 독자, 근거는 1단계 거리) | `left as is` 기록을 명령으로 대체하면 근거가 1단계 거리를 벗어남 | 작용하는 항목과 `left as is` 중 미결정 선택이 남은 항목은 원문을 페이지에 접어 유지하고, 중첩 접기만 제거함 |
| 위험 제안 R10 & 핵심 제안 PD8 (위험이 할 일 앞, 살펴볼 이유가 할 일 안) | 위험 산문과 비차단 살펴볼 이유가 실제 질문과 규칙 이탈을 가림 | 위험 등급은 최상단 상태 표에서 핵심보다도 먼저 보여 주고, 긴 위험 산문과 비차단 살펴볼 이유는 할 일 뒤 별도 섹션으로 분리(R10, PD8 변경 명시) |
| 작성 모델 제안 R14 (이해가 짧음보다 먼저) | 개별 코멘트는 친절해도 34개 스레드 합계가 11만 자에 달함 | 비전 비목표("더 긴 보고서" 배제)와 `2026-11-04` R5(minor 한 단락)에 맞추어 minor 분량 안내만 별도 하향, 한도가 아닌 안내 유지 |
| 작성 모델 제안 R1 (코드는 실행 문장을 쓰지 않음) | 코멘트 둘째 줄의 요구 행동 문구가 템플릿 문장이 될 위험 | 닫힌 목록에서 고르는 고정 문구로 구성하고, 선택지 번호 등 변수는 라벨과 값(`Option that stands until an answer: 1.`)으로 분리해 R1 준수 |
| 항상 게시되는 리뷰 R2 표 1행 (minor 표 우선 제거) | 반복되는 내용이라는 이유로 색인이 감사용 자료보다 먼저 탈락함 | minor 색인을 경량 목록으로 바꾼 뒤, 고정 설명 축약과 `refuted`, `risk-reasons`, `left` 기록을 먼저 제거하도록 `fitOrder` 조정 |
| 풀 리퀘스트 리뷰 제안 (게시 후 미수정) | 스레드 직접 링크를 본문에 넣으려면 게시 후 본문 1회 수정 또는 pending review 필요 | 1단계는 링크 문구에 위치와 `(inline)`만 명시, 2단계에서 pending review API 검증 또는 수정 전 원장 기록으로 원칙 2 준수 |
| 승인 제안 R9-R11 (승인 블록 전체 상단 배치) | 25줄 승인 블록이 핵심과 할 일을 아래로 밀어냄 | 1단계에서는 `looksLine` 줄 분리와 파일명 명시만 적용하고, 승인 상세 표 접기는 별도 합의를 거쳐 진행 |

## 의도적으로 유지해야 할 요소

개선 과정에서 아래 15가지 현재 강점은 반드시 보존해야 합니다.

1. 문제 중심 제목("무엇이 누구에게 잘못되는가")과 major 영역별 묶음.
2. 검토 커밋에 고정된 퍼머링크(`head`와 `base` 구분). 실제 스레드의 74%가 Outdated가 되는 상황에서 근거의 유효성을 지킵니다.
3. 작성 모델의 설명과 답 및 수정 단계가 실제로 적용하는 결정 작업자 원문(접힘)의 명확한 분리.
4. 작성 모델의 부분이 빠졌을 때 엔진이 문장을 지어내지 않고 라벨 아래 원문을 표시하는 폴백 원칙.
5. 내부 ID(`RIPPLE-2`)를 번호(`Finding 1`)로 치환하고, 내부 ID는 하단 `<sub>` 추적 줄에만 남기는 규칙.
6. 게시 전 비밀, 로컬 경로, 멘션(`@name`), 이슈 참조(`#12`) 정화(`Speaker`).
7. `left as is` 지적 사항에 인라인 스레드를 달지 않는 원칙.
8. `PLAUSIBLE` 사유, 검증 안 됨 표시, 검토 누락 범위, 반박된 후보의 투명한 공개.
9. 승인하지 않을 때의 간결한 한 줄(`noApprovalLine`)과 승인 시 "사람이 diff를 읽지 않았다"는 명시적 고지.
10. 길이 초과 시에도 항상 게시되며 사람을 기다리는 항목(`waitsOnPerson`)을 끝까지 보호하는 절단 구조.
11. 질문에서 뜻, 비용, 이후 규칙, 추천과 기본값(되돌리기 쉬운 선택)을 함께 제시하는 구조.
12. 언어별 문구 표 분리와 판정(`CONFIRMED`/`PLAUSIBLE`), 심각도, 식별자, 명령어 미번역 원칙.
13. 다이어그램을 major 지적 사항에만 허용하는 규칙.
14. 게시 본문과 각 코멘트 마지막 줄의 HTML 주석 마커(향후 스레드 링크와 수명 주기의 기반).
15. 설정에 따라 제외된 기존 결함을 `For a later change`로 별도 공개하고, 승인에서 제외된 판단을 투명하게 남기는 원칙.

## 검증 및 수용 기준

1. **Track 0 (정확성):** `test/review/pull-request-responses.test.ts:155-228`의 양방향 `origin` 정정 및 충돌 사례, `test/review/pull-request-form.test.ts:154-160`의 답변 완료 및 혼합 사례를 영어와 한국어로 렌더링해 상반된 행동 안내와 완료 항목의 명령 재노출이 0건임을 확인합니다.
2. **Track 1 (가독성과 노이즈):** 실제 표본 5건(#140, #144, #149, #150, #156)과 동일한 실행 데이터로 이전 형식과 새 형식을 비교해 다음 지표를 측정합니다.
   - "What needs a person" 시작 위치 (목표: 11,000~16,000자에서 3,000자 이내로 단축).
   - 인라인 코멘트에서 유형, 심각도, 요구 행동 파악 지점 (목표: 첫 두 줄 이내).
   - 인라인 코멘트 보이는 영역 평균 길이 및 행동 문장 시작 위치.
   - 60,000자 제한 도달 시 색인 보존 여부.
3. **실제 PR 독해 검증:** 본문부터 읽는 독자와 Files changed 탭의 코멘트부터 읽는 독자 각각에 대해 첫 올바른 행동까지의 시간, 잘못 연 링크 수, 본문 전용 항목 누락 여부, 좁은 화면에서의 질문 선택지 가독성을 실제 GitHub 화면에서 확인한 뒤 Track 2의 스레드 링크와 스레드 수명 주기로 확장합니다.
