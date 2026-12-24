require "rails"
require "action_controller/railtie"
require "sqlite3"

class BenchApp < Rails::Application
  config.api_only = true
  config.eager_load = true
  config.secret_key_base = SecureRandom.hex(64)
  config.logger = Logger.new(File::NULL)
  config.log_level = :error
  config.hosts.clear
end

DB = SQLite3::Database.new(ENV.fetch("BENCH_DB"))
DB.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
pages = Integer(ENV.fetch('RAIN_SQLITE_CHECKPOINT_PAGES'))
DB.execute("PRAGMA wal_autocheckpoint=#{pages}")
raise unless DB.get_first_value("PRAGMA wal_autocheckpoint") == pages
DB.results_as_hash = true
class MessagesController < ActionController::API
  def index
    render json: DB.execute("SELECT * FROM messages ORDER BY id LIMIT 100")
  end
  def create
    body = params.require(:body)
    render json: DB.get_first_row("INSERT INTO messages(body) VALUES(?) RETURNING *", [body]), status: :created
  end
end
BenchApp.initialize!
BenchApp.routes.draw do
  get "/messages", to: "messages#index"
  post "/messages", to: "messages#create"
end
run BenchApp
