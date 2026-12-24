Logger.configure(level: :error)
defmodule Messages do
  use Phoenix.Controller, formats: [:json], layouts: []
  def index(conn, _) do
    rows = Exqlite.query!(:db, "SELECT * FROM messages ORDER BY id LIMIT 100").rows
    json(conn, Enum.map(rows, fn [id, body] -> %{id: id, body: body} end))
  end
  def create(conn, %{"body" => body}) do
    [[id, value]] = Exqlite.query!(:db, "INSERT INTO messages(body) VALUES(?) RETURNING *", [body]).rows
    conn |> put_status(201) |> json(%{id: id, body: value})
  end
end
defmodule Router do
  use Phoenix.Router
  pipeline :api do
    plug Plug.Parsers, parsers: [:json], json_decoder: Jason
  end
  scope "/" do
    pipe_through :api
    get "/messages", Messages, :index
    post "/messages", Messages, :create
  end
end
{:ok, _} = Exqlite.start_link(name: :db, database: System.fetch_env!("BENCH_DB"), pool_size: 1)
Exqlite.query!(:db, "PRAGMA journal_mode=WAL")
Exqlite.query!(:db, "PRAGMA synchronous=NORMAL")
pages = String.to_integer(System.fetch_env!("RAIN_SQLITE_CHECKPOINT_PAGES"))
Exqlite.query!(:db, "PRAGMA wal_autocheckpoint=#{pages}")
[[^pages]] = Exqlite.query!(:db, "PRAGMA wal_autocheckpoint").rows
{:ok, _} = Bandit.start_link(plug: Router, ip: {127,0,0,1}, port: 3000)
Process.sleep(:infinity)
