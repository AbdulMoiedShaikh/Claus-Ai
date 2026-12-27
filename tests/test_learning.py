from __future__ import annotations

import importlib

from claus_learning_hub import LearningHub


def test_learning_hub_train_predict_and_delete(tmp_path):
    hub = LearningHub(
        db_path=tmp_path / "learn.db",
        model_path=tmp_path / "learn.pkl",
        migrate_legacy=False,
    )
    stats = hub.get_stats()
    assert stats["sklearn_available"] is True
    assert stats["fitted"] is False

    ex1 = hub.add_example("open chrome", "open_app", source="text")
    hub.add_example("launch safari", "open_app", source="text")
    hub.add_example("play jazz music", "play_music", source="speech")
    hub.add_example("put on lo-fi beats", "play_music", source="text")

    intent, confidence = hub.predict("open browser")
    assert intent == "open_app"
    assert confidence > 0.0

    updated_stats = hub.get_stats()
    assert updated_stats["fitted"] is True
    assert updated_stats["example_count"] == 4
    assert updated_stats["intent_count"] == 2

    assert hub.delete_example(ex1["id"]) is True
    assert hub.get_stats()["example_count"] == 3


def test_importing_main_has_no_side_effects():
    mod = importlib.import_module("main")
    assert hasattr(mod, "run_voice_loop")
    assert hasattr(mod, "ask_ai")
