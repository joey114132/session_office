# office.field 테스트: 세션 이름과 폴더, 요청 문장으로 분야를 고르는 규칙
import unittest

from office import field


class Guess(unittest.TestCase):
    def test_examples(self):
        cases = [
            ("수화", "/home/you", ["수어 동작 2배속으로"], "sign"),
            ("DEUX 나는가수다", "/home/you", ["deux 리듬게임 키보드 arrow key로만 하자"], "game"),
            ("Obsidian2", "/home/you", ["j3 j5 톱니 만든게 거슬림, 중력보상"], "robotics"),
            ("Block coding", "/home/you/robotics-engineering-from-scratch", ["create a website like robotics from scratch and cli"], "web"),
            ("joey-4c", "/home/you", ["what is the highest volume level we can go? speaker"], "audio"),
            ("x", "/home/you/toss_quant_desk", ["리밸런싱 봇 점검"], "trading"),
            ("wearable", "/home/you/wear_cx16", ["blender 로 조이콘 자리 렌더, 3d print"], "hardware"),
            ("회의록", "/home/you", ["주간보고 pptx 만들어줘"], "writing"),
            ("x", "/home/you", ["comfyui 로 영상 뽑아줘 쇼츠"], "video"),
            ("laptop1 파일", "/home/you", ["laptop1 에서 파일들 계속 받아와 rsync"], "ops"),
        ]
        for name, cwd, prompts, want in cases:
            self.assertEqual(field.guess(name, cwd, prompts), want, (name, prompts))

    def test_nothing_known_is_general(self):
        self.assertEqual(field.guess("joey-12", "/home/you", ["ㅇㅋ", "progress?"]), "general")

    def test_every_field_is_listed(self):
        self.assertIn("general", field.FIELDS)
        self.assertTrue(set(field.RULES) <= set(field.FIELDS))


if __name__ == "__main__":
    unittest.main()
