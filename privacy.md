---
layout: page
title: Privacy Policy
description: How PLOZEN Analytics handles Google Drive data through the owner's local Google Workspace CLI workflow.
permalink: /privacy/
---

**Last updated: December 22, 2026**

<section lang="en" markdown="1">

## English

This page covers the owner-operated PLOZEN Analytics workflow using Google's official Google Workspace command-line interface (`gwscli`) locally on Linux. It describes the current Google Drive connection and is separate from other services. The CLI sends Google API requests directly to Google; this website is not a relay for those requests.

## Google Drive data and current permissions

As of the date above, the account owner has authorized these three Google Drive scopes:

- `drive.file` allows reading, creating, changing, and deleting specific Drive files used with this app.
- `drive.metadata.readonly` allows reading information about Drive files.
- `drive.readonly` allows viewing and downloading all files in the account's Google Drive.

The current owner-requested work includes duplicate checks in personal Drive, DOCX upload or update, and file metadata and downloaded-file hash verification. The `drive.readonly` permission can allow broader reading and downloading than any one requested task.

The Google Cloud consent screen also has declarations for other services, including Gmail, Calendar, Docs, and Sheets. Those services are not authorized in the current connection and are not used by the current workflow. This page describes the three authorized Drive scopes above.

## Processing and storage

To carry out a requested task, the CLI may process Drive file names and IDs, metadata, the requested DOCX content, file hashes, and results needed to complete or verify the task. OAuth tokens and client files are kept in the local CLI configuration on the operator's Linux machine. Usage telemetry for this `gwscli` installation is disabled.

Google data returned by the CLI may be processed in the account owner's requested Orca/Codex session. That session may receive the file names, IDs, metadata, hashes, or content needed for the task. The session provider's handling is described in the [OpenAI Privacy Policy](https://openai.com/policies/privacy-policy/) and [ChatGPT data controls](https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt). Google's handling is described in the [Google Privacy Policy](https://policies.google.com/privacy).

Use of information received from Google Workspace scopes will adhere to the [Google Workspace User Data and Developer Policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy), including its Limited Use requirements. See Google's [OAuth scope reference](https://developers.google.com/identity/protocols/oauth2/scopes) for the permissions described above.

## Revocation and deletion requests

The account owner can revoke PLOZEN Analytics' Google access from [Google Account connections](https://myaccount.google.com/connections). Revocation stops future access but does not automatically delete local CLI files or information already processed in an Orca/Codex session. To request deletion of copies held by the operator, contact [mun01180@gmail.com](mailto:mun01180@gmail.com). For information processed in the Orca/Codex session, use the provider's published privacy information and account data controls.

</section>

<section lang="ko" markdown="1">

## 한국어

**최종 수정일: 2026년 12월 22일**

이 페이지는 운영자가 Linux에서 로컬로 사용하는 Google 공식 Google Workspace 명령줄 인터페이스(`gwscli`)와 PLOZEN Analytics 작업의 개인정보 처리 방식을 안내합니다. 현재 Google Drive 연결에 적용되며 다른 서비스와는 별도입니다. CLI는 Google API 요청을 Google에 직접 보내며, 이 웹사이트는 요청을 중계하지 않습니다.

## Google Drive 데이터와 현재 권한

위 날짜 기준으로 계정 소유자가 승인한 Google Drive 권한은 다음 세 가지입니다.

- `drive.file`: 이 앱에서 사용하는 특정 Drive 파일을 읽고, 만들고, 수정하고, 삭제할 수 있습니다.
- `drive.metadata.readonly`: Drive 파일 정보를 읽을 수 있습니다.
- `drive.readonly`: 계정의 모든 Google Drive 파일을 보고 다운로드할 수 있습니다.

현재 소유자가 요청한 작업에는 개인 Drive 파일 중복 확인, DOCX 업로드 또는 갱신, 파일 메타데이터와 다운로드한 파일의 해시 확인이 포함됩니다. `drive.readonly` 권한은 개별 요청 작업보다 넓은 범위의 파일 읽기와 다운로드를 허용할 수 있습니다.

Google Cloud 동의 화면에는 Gmail, Calendar, Docs, Sheets 등 다른 서비스의 권한도 선언되어 있습니다. 이 권한들은 현재 연결에서 승인되지 않았고 현재 작업에서 사용되지 않습니다. 이 페이지는 위의 세 가지 Drive 권한만 설명합니다.

## 처리 및 저장

요청한 작업을 수행하기 위해 CLI는 Drive 파일명과 ID, 메타데이터, 요청한 DOCX 내용, 파일 해시, 작업을 완료하거나 확인하는 데 필요한 결과를 처리할 수 있습니다. OAuth 토큰과 클라이언트 파일은 운영자 Linux PC의 로컬 CLI 설정에 보관됩니다. 이 `gwscli` 설치에서는 사용량 원격 측정이 비활성화되어 있습니다.

CLI가 반환한 Google 데이터는 계정 소유자가 요청한 Orca/Codex 세션에서 처리될 수 있습니다. 작업에 필요한 파일명, ID, 메타데이터, 해시 또는 내용이 해당 세션에 전달될 수 있습니다. 세션 제공자의 처리는 [OpenAI 개인정보처리방침](https://openai.com/policies/privacy-policy/)과 [ChatGPT 데이터 제어](https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt)를 확인해 주세요. Google의 처리는 [Google 개인정보처리방침](https://policies.google.com/privacy)에 설명되어 있습니다.

Google Workspace 권한으로 받은 정보는 [Google Workspace 사용자 데이터 및 개발자 정책](https://developers.google.com/workspace/workspace-api-user-data-developer-policy)의 제한적 사용(Limited Use) 요건을 포함한 규정을 준수하여 사용합니다. 위 권한의 범위는 Google의 [OAuth 권한 안내](https://developers.google.com/identity/protocols/oauth2/scopes)에서 확인할 수 있습니다.

## 권한 취소와 삭제 요청

계정 소유자는 [Google 계정 연결 설정](https://myaccount.google.com/connections)에서 PLOZEN Analytics의 Google 접근 권한을 취소할 수 있습니다. 권한을 취소하면 이후 접근은 중단되지만, 로컬 CLI 파일이나 Orca/Codex 세션에서 이미 처리된 정보가 자동으로 삭제되지는 않습니다. 운영자가 보유한 사본의 삭제를 요청하려면 [mun01180@gmail.com](mailto:mun01180@gmail.com)으로 연락해 주세요. Orca/Codex 세션에서 처리된 정보는 해당 제공자가 공개한 개인정보 안내와 계정 데이터 제어를 이용해 관리해 주세요.

</section>
