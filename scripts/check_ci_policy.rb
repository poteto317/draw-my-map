# frozen_string_literal: true

require 'psych'

class CiPolicy
  COMMAND = 'ruby scripts/check_ci_policy.rb && ruby scripts/test_ci_policy.rb'
  ACTION = %r{\A[\w-]+/[\w.-]+(?:/[\w.-]+)*@[0-9a-fA-F]{40}\z}

  def check(source)
    @lines = source.lines
    documents = Psych.parse_stream(source).children
    raise '単一の YAML 文書が必要です' unless documents.size == 1

    workflow = mapping(read(documents.first.root), 'workflow')
    permissions = mapping(workflow['permissions'], 'permissions')
    unless permissions.keys == ['contents'] && value(permissions['contents']) == 'read'
      raise 'permissions は contents: read のみにしてください'
    end
    jobs = mapping(workflow['jobs'], 'jobs')
    jobs.each { |name, job| check_job(name, job) }
    raise 'jobs.client が必要です' unless jobs.key?('client')
  end

  private

  # コメントの位置を参照できるよう、スカラーは構文木のノードのまま残す。
  def read(node)
    raise "行#{node.start_line + 1} 別名参照は禁止です" if node.alias?
    raise "行#{node.start_line + 1} 明示的なタグは対象外です" if node.tag
    return node if node.scalar?
    return node.children.map { |child| read(child) } if node.sequence?

    node.children.each_slice(2).each_with_object({}) do |(key, child), result|
      name = value(read(key))&.downcase
      raise "行#{key.start_line + 1} キーが不正です" if !name || name.empty?
      raise "行#{key.start_line + 1} マージキーは禁止です" if name == '<<'
      raise "行#{key.start_line + 1} キー重複 #{name}" if result.key?(name)

      result[name] = read(child)
    end
  end

  def value(node)
    node.value if node.is_a?(Psych::Nodes::Scalar)
  end

  def mapping(node, path)
    raise "#{path} にはマッピングが必要です" unless node.is_a?(Hash)
    node
  end

  def reject_keys(object, path, keys)
    keys.each { |key| raise "#{path}.#{key} は禁止です" if object.key?(key) }
  end

  def check_job(name, job)
    path = "jobs.#{name}"
    mapping(job, path)
    reject_keys(job, path, %w[permissions if continue-on-error uses])
    steps = job['steps']
    raise "#{path}.steps には空でない配列が必要です" unless steps.is_a?(Array) && !steps.empty?

    steps.each_with_index do |step, index|
      location = "#{path}.steps[#{index}]"
      mapping(step, location)
      reject_keys(step, location, %w[if continue-on-error])
      if step.key?('uses') && !step.key?('run')
        check_action(step, location)
      elsif step.key?('uses') || value(step['run']).to_s.strip.empty?
        raise "#{location} には run または uses の一方が必要です"
      end
    end

    return unless name == 'client'

    first, second = steps
    unless checkout?(first) && second && value(second['working-directory']) == '.' && value(second['run']) == COMMAND
      raise "#{path}.steps の先頭に checkout を置き、checkout 直後にルートで CI 方針を検査してください"
    end
  end

  def checkout?(step)
    value(step['uses']).to_s.downcase.start_with?('actions/checkout@')
  end

  def check_action(step, path)
    action = step['uses']
    raise "#{path}.uses は owner/repo@40桁の SHA が必要です" unless ACTION.match?(value(action))

    suffix = @lines[action.end_line][action.end_column..-1]
    unless action.start_line == action.end_line && /\A[ \t]+# v\d+\.\d+\.\d+[ \t]*\r?\n?\z/.match?(suffix)
      raise "#{path}.uses の行末に # vX.Y.Z が必要です"
    end
    return unless checkout?(step)

    inputs = step['with']
    unless inputs.is_a?(Hash) && value(inputs['persist-credentials']) == 'false'
      raise "#{path}.with.persist-credentials: false が必要です"
    end
  end
end

path = ARGV.fetch(0, File.expand_path('../.github/workflows/ci.yml', __dir__))
begin
  CiPolicy.new.check(File.read(path))
rescue RuntimeError, Psych::Exception, SystemCallError => e
  abort "#{path}: #{e.message}"
end
