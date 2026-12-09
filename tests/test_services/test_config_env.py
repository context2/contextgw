# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The configuration can arrive as the YAML text in CX_CONFIG, as a deploy sets it."""
import pytest

from cx.core import config

YAML = """
identity: {issuer: https://idp.example, audience: cx, jwks: auto}
admin: [group:ops]
spaces:
  handbook: {name: Handbook, read: ["*"]}
"""


def test_cx_config_text_is_the_configuration(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("CX_CONFIG", YAML)
    cfg = config.load()
    assert cfg.issuer == "https://idp.example" and list(cfg.spaces) == ["handbook"]


def test_cx_config_beats_the_file_in_the_working_folder(monkeypatch, tmp_path):
    (tmp_path / "cx.yaml").write_text("identity: {issuer: https://file, audience: cx}\n")
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("CX_CONFIG", YAML)
    assert config.load().issuer == "https://idp.example"


def test_an_explicit_path_beats_cx_config(monkeypatch, tmp_path):
    file = tmp_path / "other.yaml"
    file.write_text("identity: {issuer: https://file, audience: cx}\n")
    monkeypatch.setenv("CX_CONFIG", YAML)
    assert config.load(file).issuer == "https://file"


def test_an_empty_cx_config_is_ignored(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("CX_CONFIG", "  \n")
    assert config.load().issuer == config.DEFAULTS["identity"]["issuer"]


BAD = [("spaces: [unclosed", "not valid YAML"), ("- just\n- a list", "must be a mapping")]


@pytest.mark.parametrize("text,message", BAD)
def test_a_bad_cx_config_says_what_is_wrong(monkeypatch, tmp_path, text, message):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("CX_CONFIG", text)
    with pytest.raises(config.ConfigError, match=message):
        config.load()
