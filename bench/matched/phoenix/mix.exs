defmodule Sprint.MixProject do
  use Mix.Project
  def project, do: [app: :sprint, version: "0.1.0", deps: [{:phoenix,"~> 1.8.0"},{:bandit,"~> 1.0"},{:jason,"~> 1.4"},{:exqlite,"~> 0.43.0"}]]
  def application, do: [extra_applications: [:logger]]
end
