# 하차 파도 지도 — 데이터·글꼴 다시 만들기와 미리 보기
PY ?= ../subway-contest-2026/.venv/bin/python
SRC ?= ../subway-contest-2026

data:   ## 공개본 분석 결과에서 사이트 데이터 만들기
	$(PY) -W ignore tools/build_data.py $(SRC)/analysis

ledger: ## 설치현황·빠른하차·설치정보(tools/src)에서 장부 목록 만들기
	$(PY) -W ignore tools/build_ledger.py

fonts:  ## 문구·역 이름을 고친 뒤 글꼴 다시 줄이기
	$(PY) tools/build_fonts.py $(SRC)/round2/fonts

serve:  ## http://127.0.0.1:5231
	python3 -m http.server 5231 --bind 127.0.0.1 --directory docs

.PHONY: data ledger fonts serve
