# frozen_string_literal: true

require 'open3'
require 'tempfile'
require 'rbconfig'

WORKFLOW = File.read(File.expand_path('../.github/workflows/ci.yml', __dir__))
CHECK = File.join(__dir__, 'check_ci_policy.rb')

def check(source, reason = nil)
  Tempfile.create('ci.yml') do |file|
    file.write(source)
    file.close
    output, status = Open3.capture2e(RbConfig.ruby, CHECK, file.path)
    if reason
      abort "期待した違反「#{reason}」を検出できませんでした。#{output}" unless
        status.exitstatus == 1 && output.start_with?("#{file.path}:") && output.include?(reason)
    elsif !status.success?
      abort output
    end
  end
end

def mutate(pattern, replacement, reason)
  source = WORKFLOW.sub(pattern) { replacement }
  abort "変異対象がありません。#{pattern}" if source == WORKFLOW
  check(source, reason)
end

check(WORKFLOW)
%w[v7 abc1234].each { |ref| mutate(/setup-node@\h+/, "setup-node@#{ref}", '40桁') }
['', '# v7', '# v1.2.3 extra', "\n        # v1.2.3"].each do |suffix|
  mutate(/# v\d+\.\d+\.\d+/, suffix, '# vX.Y.Z')
end
mutate('persist-credentials: false', 'other: false', 'persist-credentials')
mutate('persist-credentials: false', 'persist-credentials: true', 'persist-credentials')
mutate(/actions\/checkout@\h+/, 'Actions/Checkout@' + 'a' * 40, nil)
%w[if continue-on-error].each do |key|
  mutate('collab-worker:', "collab-worker:\n    '#{key.upcase}': false", key)
  mutate('run: npm test', "run: npm test\n        #{key}: false", key)
end
mutate('contents: read', 'contents: write', 'permissions')
mutate('contents: read', "contents: read\n  issues: read", 'permissions')
mutate('collab-worker:', "collab-worker:\n    permissions: {}", 'permissions')
mutate('contents: read', "contents: read\n  Contents: read", '重複')
mutate('name: CI', 'name: *alias', '別名')
mutate('name: CI', '<<: {}', 'マージ')
mutate('steps:', 'other:', 'steps')
mutate('jobs:', "---\njobs:", '単一')
mutate('run: npm test', 'name: empty', 'run または uses')

command = 'ruby scripts/check_ci_policy.rb && ruby scripts/test_ci_policy.rb'
mutate("- run: #{command}", "- run: echo before-check\n      - run: #{command}", 'checkout 直後')
mutate(command, 'true', 'checkout 直後')
mutate('working-directory: .', 'working-directory: client', 'checkout 直後')
puts 'CI 方針の変異テスト成功'
