# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""GATEWAY_VALUES is a file or the YAML text itself, as a deploy sets it."""
import pytest
from typer.testing import CliRunner

from contextgw.core import config
from contextgw.main import app

YAML = """
identity: {issuer: https://idp.example, audience: cx, jwks: keys/jwks.json}
admin: [group:ops]
spaces:
  handbook: {name: Handbook, read: ["*"]}
"""


def test_yaml_text_is_the_configuration(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    cfg = config.load(YAML)
    assert cfg.issuer == "https://idp.example" and list(cfg.spaces) == ["handbook"]


def test_a_flow_mapping_on_one_line_is_text_too(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    assert config.load("{identity: {issuer: https://one.example, audience: cx, jwks: keys/jwks.json}}").issuer == "https://one.example"


def test_a_path_is_still_a_path(tmp_path):
    file = tmp_path / "other.yaml"
    file.write_text("identity: {issuer: https://file, audience: cx}\n")
    assert config.load(file).issuer == "https://file" and config.load(str(file)).issuer == "https://file"


def test_text_beats_the_file_in_the_working_folder(monkeypatch, tmp_path):
    (tmp_path / "values.yaml").write_text("identity: {issuer: https://file, audience: cx}\n")
    monkeypatch.chdir(tmp_path)
    assert config.load(YAML).issuer == "https://idp.example"


def test_a_missing_file_says_so(tmp_path):
    with pytest.raises(config.ConfigError, match="cannot read"):
        config.load(tmp_path / "nope.yaml")


BAD = [("spaces: [unclosed\nmore: 1", "not valid YAML"), ("- just\n- a list", "must be a mapping")]


@pytest.mark.parametrize("text,message", BAD)
def test_bad_text_says_what_is_wrong(monkeypatch, tmp_path, text, message):
    monkeypatch.chdir(tmp_path)
    with pytest.raises(config.ConfigError, match=message):
        config.load(text)


def test_the_environment_variable_reaches_the_command_line(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("GATEWAY_VALUES", YAML)
    done = CliRunner().invoke(app, ["check"])
    assert done.exit_code == 0 and "configuration ok" in done.output
    monkeypatch.setenv("GATEWAY_VALUES", "- just\n- a list")
    bad = CliRunner().invoke(app, ["check"])
    assert bad.exit_code == 1 and "must be a mapping" in bad.output


def test_the_old_console_file_name_is_moved_to_spaces_yaml(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("DATA_DIR", str(tmp_path / "data"))
    (tmp_path / "data").mkdir()
    (tmp_path / "data" / "console-spaces.yaml").write_text("spaces: {}\n")
    cfg = config.load(YAML)
    assert cfg.console_spaces_file == str(tmp_path / "data" / "spaces.yaml")
    assert (tmp_path / "data" / "spaces.yaml").read_text() == "spaces: {}\n"
    assert not (tmp_path / "data" / "console-spaces.yaml").exists()


def test_values_yaml_is_the_default_file_and_cx_yaml_is_not_read(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    (tmp_path / "cx.yaml").write_text("identity: {issuer: https://old-name, audience: cx}\n")
    assert config.load().issuer == config.ISSUER
    (tmp_path / "values.yaml").write_text("identity: {issuer: https://values, audience: cx}\n")
    assert config.load().issuer == "https://values"


@pytest.mark.parametrize("text, words", [
    ("identity: {provider: {issuer: https://idp.example}}", "identity.provider is no longer supported"),
    ("identity: {jwks: auto}", "identity.jwks must be a file"),
    ("identity: {jwks: https://idp.example/jwks.json}", "identity.jwks must be a file"),
])
def test_a_second_issuer_or_remote_keys_stop_startup_and_say_why(text, words):
    with pytest.raises(config.ConfigError, match=words):
        config.load("{" + text + "}")
