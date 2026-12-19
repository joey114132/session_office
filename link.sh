#!/bin/bash
# 폰과 desktop 에서 열 주소를 출력한다 (tailscale 안에서만 열린다).
echo "http://$(tailscale ip -4 | head -1):8780/"
